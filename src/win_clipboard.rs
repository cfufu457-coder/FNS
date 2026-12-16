//! Windows clipboard adapter, used only by the trusted note editor's explicit
//! Paste Photo action. There is no timer, listener or remote WebView access
//! that starts a clipboard read. The UI polls completion of one requested job.
use crate::browser_photo_codec::{MAX_DIB_BYTES, MAX_PNG_BYTES, clipboard_jpeg, plausible};
use std::{
    io, slice,
    sync::mpsc::{self, Receiver, TryRecvError},
    thread,
    time::{Duration, Instant},
};
use windows::{
    Win32::{
        Foundation::HGLOBAL,
        System::{
            DataExchange::{
                CloseClipboard, GetClipboardData, GetClipboardSequenceNumber, OpenClipboard,
                RegisterClipboardFormatW,
            },
            Memory::{GlobalLock, GlobalSize, GlobalUnlock},
        },
    },
    core::w,
};

// Standard Win32 clipboard formats; the adapter never requests text, HTML,
// a drop handle, an HBITMAP, or a filename from the clipboard.
const CF_DIB: u32 = 8;
const CF_DIBV5: u32 = 17;

struct Clipboard;
impl Clipboard {
    fn open(sequence: u32) -> Option<Self> {
        for i in 0..4 {
            unsafe {
                if OpenClipboard(None).is_ok() {
                    let open = Self;
                    return (GetClipboardSequenceNumber() == sequence).then_some(open);
                }
            }
            if i < 3 {
                thread::sleep(Duration::from_millis(25));
            }
        }
        None
    }

    fn copy(&self, format: u32, limit: usize, is_png: bool) -> Option<Vec<u8>> {
        if format == 0 {
            return None;
        }
        unsafe {
            // These three raster formats use HGLOBAL per the Win32
            // clipboard contract. The OS retains ownership of the handle.
            let memory = HGLOBAL(GetClipboardData(format).ok()?.0);
            let len = GlobalSize(memory);
            if len == 0 || len > limit {
                return None;
            }
            let data = GlobalLock(memory).cast::<u8>();
            if data.is_null() {
                return None;
            }
            let hold = Locked(memory);
            // The clipboard remains open and the allocation locked until
            // after we have validated its bounded shape and copied it.
            let bytes = slice::from_raw_parts(data, len);
            let owned = plausible(bytes, is_png).then(|| bytes.to_vec());
            drop(hold);
            owned
        }
    }

    fn dib(&self) -> Option<Vec<u8>> {
        self.copy(CF_DIBV5, MAX_DIB_BYTES, false)
            .or_else(|| self.copy(CF_DIB, MAX_DIB_BYTES, false))
    }
}
impl Drop for Clipboard {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseClipboard();
        }
    }
}
struct Locked(HGLOBAL);
impl Drop for Locked {
    fn drop(&mut self) {
        unsafe {
            let _ = GlobalUnlock(self.0);
        }
    }
}

fn read(sequence: u32) -> Option<String> {
    let png = unsafe { RegisterClipboardFormatW(w!("PNG")) };
    let clipboard = Clipboard::open(sequence)?;
    if let Some(data) = clipboard.copy(png, MAX_PNG_BYTES, true) {
        // A failed PNG decode may fall back to a DIB only if the clipboard
        // still holds the exact same copy action (not some later app's image).
        let captured = unsafe { GetClipboardSequenceNumber() };
        drop(clipboard);
        if let Some(uri) = clipboard_jpeg(&data, true) {
            return Some(uri);
        }
        let fallback = Clipboard::open(captured)?.dib()?;
        clipboard_jpeg(&fallback, false)
    } else {
        let fallback = clipboard.dib()?;
        drop(clipboard);
        clipboard_jpeg(&fallback, false)
    }
}

struct Pending {
    id: Option<u64>,
    started: Instant,
    rx: Receiver<Option<String>>,
}

#[derive(Default)]
pub struct Reader(Option<Pending>);

impl Reader {
    /// Called only on the workspace STA after an explicit trusted command.
    pub fn request(&mut self, id: u64) -> io::Result<()> {
        if self.0.is_some() {
            return Err(io::ErrorKind::WouldBlock.into());
        }
        let sequence = unsafe { GetClipboardSequenceNumber() };
        if sequence == 0 {
            return Err(io::ErrorKind::PermissionDenied.into());
        }
        let (tx, rx) = mpsc::channel();
        thread::Builder::new()
            .name("fns-clipboard-photo".into())
            .spawn(move || {
                // Clipboard content is controlled by another process, which may
                // block delayed rendering. It must not block FNS or its autosave.
                let _ = tx.send(read(sequence));
            })?;
        self.0 = Some(Pending {
            id: Some(id),
            started: Instant::now(),
            rx,
        });
        Ok(())
    }

    pub fn completion(&mut self) -> Option<(u64, Option<String>)> {
        let job = self.0.as_mut()?;
        let photo = match job.rx.try_recv() {
            Ok(photo) => photo,
            Err(TryRecvError::Disconnected) => None,
            Err(TryRecvError::Empty) if job.started.elapsed() >= Duration::from_secs(8) => {
                // Reply once, without spawning another reader while a
                // stalled clipboard owner holds up the first request.
                return job.id.take().map(|id| (id, None));
            }
            Err(TryRecvError::Empty) => return None,
        };
        self.0.take()?.id.map(|id| (id, photo))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture(overdue: bool) -> (Reader, mpsc::Sender<Option<String>>) {
        let (tx, rx) = mpsc::channel();
        let started = Instant::now()
            .checked_sub(Duration::from_secs(if overdue { 9 } else { 0 }))
            .unwrap();
        (
            Reader(Some(Pending {
                id: Some(12),
                started,
                rx,
            })),
            tx,
        )
    }

    #[test]
    fn user_requested_photo_settles_once_without_reading_system_clipboard() {
        let (mut reader, tx) = fixture(false);
        assert!(reader.completion().is_none());
        // A second trusted click is rejected while the first is outstanding.
        // That call never touches the real clipboard, so this test is isolated.
        assert_eq!(
            reader.request(13).unwrap_err().kind(),
            io::ErrorKind::WouldBlock
        );
        let photo = "data:image/jpeg;base64,fixture".to_owned();
        tx.send(Some(photo.clone())).unwrap();
        assert_eq!(reader.completion(), Some((12, Some(photo))));
        assert!(reader.completion().is_none());
    }

    #[test]
    fn late_photo_cannot_insert_after_user_request_timed_out() {
        let (mut reader, tx) = fixture(true);
        assert_eq!(reader.completion(), Some((12, None)));
        assert!(reader.completion().is_none());
        assert!(reader.request(13).is_err());
        tx.send(Some("discarded".into())).unwrap();
        assert!(reader.completion().is_none());
        assert!(reader.0.is_none());
    }
}
