//! Native playback probe. Run under Xvfb (or on a development desktop) with
//! FNS_TEST_NOTE_VIDEO pointing to a short MP4 or WebM, at least 0.5 s long.
use super::*;
use std::{io::Write, path::Path};

struct Probe {
    profile: crate::note_media::MediaStore,
    html: String,
    result: RefCell<String>,
}

unsafe extern "C" fn video_resource(request: Ptr, data: Ptr) {
    let probe = unsafe { &*data.cast::<Probe>() };
    unsafe {
        let uri = CStr::from_ptr(webkit_uri_scheme_request_get_uri(request));
        if uri == HOME {
            let bytes = probe.html.as_bytes();
            let stream = g_memory_input_stream_new_from_data(bytes.as_ptr().cast(), bytes.len() as isize, None);
            webkit_uri_scheme_request_finish(request, stream, bytes.len() as i64, c"text/html".as_ptr());
            g_object_unref(stream);
        } else if let Some(media) = uri.to_str().ok()
            .and_then(|u| u.strip_prefix("fns://app/"))
            .and_then(|u| probe.profile.open(u))
        {
            if !serve_note_media(request, media) {
                quit_with(probe, "media handler failed".into());
            }
        } else {
            quit_with(probe, format!("unexpected URL {uri:?}"));
        }
    }
}

fn quit_with(probe: &Probe, message: String) {
    *probe.result.borrow_mut() = message;
    unsafe { gtk_main_quit() };
}

unsafe extern "C" fn probe_message(_: Ptr, result: Ptr, data: Ptr) {
    unsafe {
        let probe = &*data.cast::<Probe>();
        let value = webkit_javascript_result_get_js_value(result);
        let value = jsc_value_to_string(value);
        let message = CStr::from_ptr(value).to_string_lossy().into_owned();
        g_free(value.cast());
        quit_with(probe, message);
    }
}

unsafe extern "C" fn timeout(data: Ptr) -> c_int {
    quit_with(unsafe { &*data.cast::<Probe>() }, "timeout waiting for playback".into());
    0
}

#[test]
#[ignore = "requires a display and FNS_TEST_NOTE_VIDEO fixture"]
fn local_video_plays_through_native_scheme() {
    let input = std::env::var_os("FNS_TEST_NOTE_VIDEO").expect("missing fixture path");
    let root = std::env::temp_dir().join(format!(
        "fns-native-media-{}-{}", std::process::id(),
        std::time::UNIX_EPOCH.elapsed().unwrap().as_nanos()
    ));
    std::fs::create_dir(&root).unwrap();
    let media = crate::note_media::MediaStore::new(&root);
    let stored = serde_json::to_value(media.import(Path::new(&input)).unwrap()).unwrap();
    let id = stored["id"].as_str().unwrap();
    let html = format!(
        "<!doctype html><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline'; media-src 'self'\">\
         <video muted controls></video><script>const v=document.querySelector('video');\
         const out=s=>window.webkit.messageHandlers.probe.postMessage(s);\
         v.addEventListener('error',()=>out('media error '+v.error?.code+' '+v.error?.message));\
         v.addEventListener('loadedmetadata',()=>{{if(v.duration<0.5)out('fixture too short');v.currentTime=v.duration*0.55;}});\
         v.addEventListener('seeked',()=>v.play().catch(e=>out('play failed '+e)));\
         v.addEventListener('timeupdate',()=>{{if(v.currentTime>v.duration*0.68&&v.readyState>=2)out('played and seeked');}});\
         v.src='./note-media/{id}';</script>"
    );
    let probe = Box::new(Probe { profile: media, html, result: RefCell::new(String::new()) });
    let data = (&*probe as *const Probe).cast_mut().cast();
    unsafe {
        assert_ne!(gtk_init_check(null_mut(), null_mut()), 0, "GTK test requires a display");
        let context = webkit_web_context_new_ephemeral();
        let security = webkit_web_context_get_security_manager(context);
        webkit_security_manager_register_uri_scheme_as_secure(security, c"fns".as_ptr());
        webkit_web_context_register_uri_scheme(context, c"fns".as_ptr(), video_resource, data, None);
        let view = webkit_web_view_new_with_context(context);
        let manager = webkit_web_view_get_user_content_manager(view);
        assert_ne!(webkit_user_content_manager_register_script_message_handler(manager, c"probe".as_ptr()), 0);
        g_signal_connect_data(manager, c"script-message-received::probe".as_ptr(),
            cb!(probe_message), data, None, 0);
        let window = gtk_window_new(0);
        gtk_container_add(window, view);
        gtk_widget_show_all(window);
        webkit_web_view_load_uri(view, HOME.as_ptr());
        let deadline = g_timeout_add(12_000, timeout, data);
        gtk_main();
        if probe.result.borrow().as_str() != "timeout waiting for playback" {
            g_source_remove(deadline);
        }
        gtk_widget_destroy(window);
        g_object_unref(context);
    }
    let _ = std::io::stdout().flush();
    std::fs::remove_dir_all(root).unwrap();
    assert_eq!(probe.result.borrow().as_str(), "played and seeked");
}
