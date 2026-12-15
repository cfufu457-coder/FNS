//! Generate synthetic board and note samples, never real folders or workspace
//! data. Verify these with Office-compatible readers in tests/verify_documents.py.
#[path = "../src/exports.rs"]
mod exports;

use base64::{Engine, engine::general_purpose};
use image::ImageEncoder;
use serde_json::json;
use std::{env, fs, path::PathBuf};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let dir = env::args_os()
        .nth(1)
        .map(PathBuf::from)
        .ok_or("Pass a directory for synthetic samples")?;
    fs::create_dir_all(&dir)?;
    let mut image = Vec::new();
    let w = 420u32;
    let h = 145u32;
    let art: Vec<u8> = (0..w * h)
        .flat_map(|i| {
            let (x, y) = (i % w, i / w);
            if x > 35 && x < 180 && y > 20 && y < 125 {
                [126, 83, 205]
            } else if x > 210 && x < 385 && y > 20 && y < 125 {
                [57, 157, 122]
            } else {
                [246, 238, 254]
            }
        })
        .collect();
    image::codecs::png::PngEncoder::new(&mut image).write_image(
        &art,
        w,
        h,
        image::ExtendedColorType::Rgb8,
    )?;
    let inline = general_purpose::STANDARD.encode(image);
    let note_one = format!(
        r#"<h2>План расследования</h2><p><strong>Факт</strong> &amp; <em>проверка</em>; <u>подчёркнуто</u><br>После &lt;контакта&gt; работаем вместе. 📁</p><ol><li>Первый шаг</li><li>Второй шаг</li></ol><figure><div class="img-drag">Не должно появиться</div><img src="data:image/png;base64,{inline}" alt="Фиолетовый и зелёный маркеры"><div class="img-bar"><button>Не должно появиться</button></div></figure><script>NO SCRIPT</script><img src="https://invalid.example/fake.png" alt="Внешнее изображение не загружается">"#
    );
    let long=(1..=68).map(|i|format!("<p>Абзац {i}: следователь проверяет каждую заметку, документы, изображения и связи между уликами.</p>")).collect::<String>();
    let note_two = format!("<p>Продолжение примера</p>{long}<p>Последняя строка протокола</p>");
    let board = json!({"title":"Доска «Север»","notes":[{"title":"Улики","html":note_one},{"title":"Обзор","html":note_two}]});
    let note = json!({"title":"Улики","notes":[{"title":"Улики","html":note_one}]});
    for format in ["pdf", "docx", "pptx", "txt", "md"] {
        fs::write(
            dir.join(format!("board.{format}")),
            exports::render(format, &board)?,
        )?;
        fs::write(
            dir.join(format!("note.{format}")),
            exports::render(format, &note)?,
        )?;
    }
    Ok(())
}
