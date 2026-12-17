//! 端到端管线测试：合成一张"斜放的文档照片"，验证检测→矫正→滤镜→存储→导出全链路

use image::{Rgb, RgbImage};
use scanking_core::detect::detect_quad;
use scanking_core::filters::{apply_filter, apply_filter_with_params, BwParams, Filter};
use scanking_core::geometry::{dist, order_quad, warp_quad, Pt};
use scanking_core::store::Store;

/// 生成深色背景 + 倾斜亮色"文档"的合成照片，返回 (图像, 真实四角)
fn synth_photo() -> (RgbImage, [Pt; 4]) {
    let (w, h) = (1000u32, 750u32);
    let quad: [Pt; 4] = [
        [230.0, 130.0],
        [830.0, 180.0],
        [780.0, 620.0],
        [180.0, 560.0],
    ];
    let mut img = RgbImage::from_pixel(w, h, Rgb([58, 62, 70]));
    let inside = |x: f32, y: f32| -> bool {
        let mut sign = 0i32;
        for i in 0..4 {
            let a = quad[i];
            let b = quad[(i + 1) % 4];
            let c = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
            let s = if c >= 0.0 { 1 } else { -1 };
            if sign == 0 {
                sign = s;
            } else if s != sign {
                return false;
            }
        }
        true
    };
    for y in 0..h {
        for x in 0..w {
            if inside(x as f32, y as f32) {
                let shade = 232 - (y as f32 * 0.02) as u8;
                img.put_pixel(x, y, Rgb([shade, shade, shade.saturating_sub(3)]));
            }
        }
    }
    for row in 0..6 {
        let y0 = 240 + row * 55;
        for y in y0..(y0 + 14) {
            for x in 320..700 {
                if inside(x as f32, y as f32) {
                    img.put_pixel(x, y as u32, Rgb([40, 40, 45]));
                }
            }
        }
    }
    (img, quad)
}

fn jpeg_bytes(img: &RgbImage) -> Vec<u8> {
    let mut out = Vec::new();
    let mut enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 90);
    enc.encode_image(img).unwrap();
    out
}

#[test]
fn test_detect_quad_accuracy() {
    let (img, truth) = synth_photo();
    let detected = order_quad(detect_quad(&img));
    let truth = order_quad(truth);
    for i in 0..4 {
        let d = dist(detected[i], truth[i]);
        assert!(
            d < 25.0,
            "角点 {} 偏差过大: {:?} vs {:?} (d={})",
            i,
            detected[i],
            truth[i],
            d
        );
    }
}

#[test]
fn test_detect_quad_prefers_document_over_full_frame() {
    let (w, h) = (600u32, 800u32);
    let mut img = RgbImage::from_pixel(w, h, Rgb([72, 74, 78]));
    let outer = [[20.0f32, 20.0], [580.0, 20.0], [580.0, 780.0], [20.0, 780.0]];
    let inner = [[150.0f32, 180.0], [470.0, 160.0], [500.0, 640.0], [130.0, 660.0]];
    for y in 0..h {
        for x in 0..w {
            let inside = |quad: &[[f32; 2]; 4]| {
                let mut sign = 0i32;
                for i in 0..4 {
                    let a = quad[i];
                    let b = quad[(i + 1) % 4];
                    let c = (b[0] - a[0]) * (y as f32 - a[1])
                        - (b[1] - a[1]) * (x as f32 - a[0]);
                    let s = if c >= 0.0 { 1 } else { -1 };
                    if sign == 0 { sign = s; } else if s != sign { return false; }
                }
                true
            };
            if inside(&outer) {
                img.put_pixel(x, y, Rgb([95, 97, 100]));
            }
            if inside(&inner) {
                img.put_pixel(x, y, Rgb([238, 238, 232]));
            }
        }
    }

    let detection = scanking_core::detect::detect_quad_with_confidence(&img);
    let detected = order_quad(detection.quad);
    let truth = order_quad(inner);
    for i in 0..4 {
        let d = dist(detected[i], truth[i]);
        assert!(
            d < 35.0,
            "内页角点 {} 误选外框或背景: {:?} vs {:?} (d={})",
            i,
            detected[i],
            truth[i],
            d
        );
    }
}

#[test]
fn test_pending_import_finishes_in_background_stage() {
    let root = std::env::temp_dir().join(format!("sk_pending_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    let store = Store::open(&root).unwrap();
    let doc = store.create_doc("异步处理").unwrap();
    let (img, _) = synth_photo();

    let pending = store.add_page_pending(&doc.id, &jpeg_bytes(&img)).unwrap();
    assert!(pending.meta.processing);
    assert!(std::path::Path::new(&pending.thumb).exists());
    assert!(std::path::Path::new(&pending.work).exists());
    assert_eq!(
        std::path::Path::new(&pending.preview).file_name().unwrap(),
        "source.jpg"
    );
    assert_eq!(pending.thumb, pending.work);
    let page_dir = std::path::Path::new(&pending.work).parent().unwrap();
    assert!(!page_dir.join("preview.jpg").exists());
    assert!(!page_dir.join("orig.jpg").exists());
    assert!(!page_dir.join("work.jpg").exists());
    assert!(!page_dir.join("thumb.jpg").exists());
    let cover = store.list_docs().unwrap()[0].cover.clone().unwrap();
    assert!(std::path::Path::new(&cover).exists());

    let completed = store.process_pending_page(&doc.id, &pending.meta.id).unwrap();
    assert!(!completed.meta.processing);
    // 合成文档边框清晰，真实置信度应明显高于"提示手动检查"的 0.45 门槛
    let conf = completed.detection_confidence.expect("应有检测置信度");
    assert!(conf > 0.5, "清晰文档检测置信度过低: {conf}");
    assert_ne!(completed.thumb, completed.work);
    assert!(std::path::Path::new(&completed.preview).exists());
    assert!(std::path::Path::new(&completed.thumb).exists());
    assert!(page_dir.join("orig.jpg").exists());
    assert!(!page_dir.join("source.jpg").exists());
    assert!(completed.quad.iter().any(|point| point[0] != 0.0 || point[1] != 0.0));

    let png_doc = store.create_doc("PNG 导入").unwrap();
    let mut png_bytes = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgb8(img)
        .write_to(&mut png_bytes, image::ImageFormat::Png)
        .unwrap();
    let png_pending = store.add_page_pending(&png_doc.id, png_bytes.get_ref()).unwrap();
    assert!(png_pending.preview.ends_with("source.png"));
    let png_completed = store
        .process_pending_page(&png_doc.id, &png_pending.meta.id)
        .unwrap();
    assert!(!png_completed.meta.processing);
    assert!(std::path::Path::new(&png_completed.preview).exists());

    store.delete_doc(&doc.id).unwrap();
    store.delete_doc(&png_doc.id).unwrap();
    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn test_warp_produces_upright_page() {
    let (img, truth) = synth_photo();
    let warped = warp_quad(&img, order_quad(truth));
    assert!(warped.width() >= 500 && warped.height() >= 350);
    for (x, y) in [
        (8u32, 8u32),
        (warped.width() - 8, 8),
        (warped.width() - 8, warped.height() - 8),
        (8, warped.height() - 8),
    ] {
        let p = warped.get_pixel(x, y);
        assert!(p[0] > 150, "角 ({},{}) 不是纸面: {:?}", x, y, p);
    }
}

#[test]
fn test_filters_run() {
    let (img, truth) = synth_photo();
    let warped = warp_quad(&img, order_quad(truth));
    for f in [
        Filter::Original,
        Filter::Enhance,
        Filter::Bw,
        Filter::BwRed,
        Filter::Gray,
        Filter::Shadow,
    ] {
        let out = apply_filter(&warped, f);
        assert_eq!((out.width(), out.height()), (warped.width(), warped.height()));
    }
    let bw = apply_filter(&warped, Filter::Bw);
    // Sauvola 软边界：绝大多数像素接近纯黑白，仅边缘有窄幅灰度过渡
    let binary = bw.pixels().filter(|p| p[0] <= 16 || p[0] >= 239).count();
    assert!(
        binary as f32 > bw.pixels().len() as f32 * 0.95,
        "黑白输出应接近二值，纯黑白占比不足: {:.3}",
        binary as f32 / bw.pixels().len() as f32
    );
    let enh = apply_filter(&warped, Filter::Enhance);
    let center_bg = enh.get_pixel(30, 30);
    assert!(center_bg[0] > 200, "增强后纸面不够亮: {:?}", center_bg);
}

#[test]
fn test_bw_params_and_presets_change_output() {
    assert_eq!(BwParams::from_preset("soft"), Some(BwParams::soft()));
    assert_eq!(BwParams::from_preset("classic"), Some(BwParams::classic()));
    assert_eq!(BwParams::from_preset("high"), Some(BwParams::high_contrast()));
    assert_eq!(BwParams::from_preset("unknown"), None);

    let (img, truth) = synth_photo();
    let warped = warp_quad(&img, order_quad(truth));
    let soft = apply_filter_with_params(&warped, Filter::Bw, BwParams::soft());
    let classic = apply_filter_with_params(&warped, Filter::Bw, BwParams::classic());
    let high = apply_filter_with_params(&warped, Filter::Bw, BwParams::high_contrast());
    assert_ne!(soft.as_raw(), classic.as_raw(), "柔和档应与经典档不同");
    assert_ne!(high.as_raw(), classic.as_raw(), "高对比档应与经典档不同");
    assert_eq!(classic.as_raw(), apply_filter(&warped, Filter::Bw).as_raw(), "默认参数兼容旧接口");

    for out in [&soft, &classic, &high] {
        let binary = out.pixels().filter(|p| p[0] <= 16 || p[0] >= 239).count();
        assert!(
            binary as f32 > out.pixels().len() as f32 * 0.90,
            "参数化输出仍应保持高对比二值化"
        );
    }
}

#[test]
fn test_bw_red_preserves_faint_lines_and_red_stamps() {
    assert_eq!(Filter::from_name("bw_red"), Filter::BwRed);
    let mut img = image::RgbImage::from_pixel(65, 65, image::Rgb([255, 255, 255]));
    for x in 10..55 {
        img.put_pixel(x, 32, image::Rgb([195, 195, 195]));
    }
    for y in 30..35 {
        for x in 30..35 {
            img.put_pixel(x, y, image::Rgb([210, 50, 45]));
        }
    }
    for y in 39..44 {
        for x in 39..44 {
            img.put_pixel(x, y, image::Rgb([211, 140, 174]));
        }
    }
    img.put_pixel(35, 32, image::Rgb([150, 130, 142]));
    img.put_pixel(8, 8, image::Rgb([210, 50, 45]));
    img.put_pixel(9, 8, image::Rgb([120, 100, 112]));

    let bw = apply_filter(&img, Filter::Bw);
    let bw_red = apply_filter(&img, Filter::BwRed);
    assert!(
        bw.get_pixel(20, 32)[0] < 200,
        "改进后的黑白滤镜也应保留淡细线"
    );
    assert!(bw_red.get_pixel(20, 32)[0] < 200, "黑字红章滤镜应保留淡细线");
    assert_eq!(bw_red.get_pixel(32, 32), &image::Rgb([255, 0, 0]));
    assert_eq!(bw_red.get_pixel(40, 40), &image::Rgb([255, 0, 0]));
    let red_fringe = bw_red.get_pixel(35, 32);
    assert_eq!(red_fringe[0], red_fringe[1], "弱色偏边缘不应被染成红色");
    assert_eq!(red_fringe[1], red_fringe[2]);
    let isolated_red = bw_red.get_pixel(8, 8);
    assert_eq!(isolated_red[0], isolated_red[1], "孤立红色噪点应被滤除");
    assert_eq!(isolated_red[1], isolated_red[2]);
    assert_eq!(bw_red.get_pixel(5, 5), &image::Rgb([255, 255, 255]));

    let mut paper = image::RgbImage::from_pixel(65, 65, image::Rgb([210, 218, 226]));
    paper.put_pixel(32, 32, image::Rgb([180, 190, 200]));
    let denoised = apply_filter(&paper, Filter::BwRed);
    assert!(
        denoised.get_pixel(32, 32)[0] > 200,
        "孤立的浅色纸面噪点不应变成黑点"
    );

    let mut pink_paper = image::RgbImage::from_pixel(65, 65, image::Rgb([255, 205, 215]));
    for y in 25..40 {
        for x in 25..40 {
            pink_paper.put_pixel(x, y, image::Rgb([210, 50, 45]));
        }
    }
    let pink_filtered = apply_filter(&pink_paper, Filter::BwRed);
    assert_eq!(
        pink_filtered.get_pixel(32, 32),
        &image::Rgb([255, 0, 0]),
        "粉色纸上的红章应保留"
    );
    assert_eq!(
        pink_filtered.get_pixel(10, 10)[0],
        pink_filtered.get_pixel(10, 10)[1],
        "粉色纸面不能误判为红章"
    );
    assert!(
        pink_filtered.get_pixel(10, 10)[0] > 200,
        "粉色纸面应归一为白色"
    );

    let mut cyan_text = image::RgbImage::from_pixel(65, 65, image::Rgb([255, 255, 255]));
    for x in 10..55 {
        cyan_text.put_pixel(x, 32, image::Rgb([190, 220, 240]));
    }
    let ordinary = apply_filter(&cyan_text, Filter::Bw);
    let color_aware = apply_filter(&cyan_text, Filter::BwRed);
    assert!(
        ordinary.get_pixel(20, 32)[0] < 40,
        "改进后的黑白滤镜也应保留低对比蓝色细线"
    );
    assert!(
        color_aware.get_pixel(20, 32)[0] < 40,
        "黑字红章滤镜应利用红通道保留低对比蓝色细线"
    );
}

#[test]
fn test_bw_red_no_red_bleed_and_colored_background_contrast() {
    // 问题一：文字笔画的暗红色色散（成片、超过连通域去噪阈值）不应被染成红色
    let mut fringed = image::RgbImage::from_pixel(65, 65, image::Rgb([255, 255, 255]));
    for x in 10..55 {
        fringed.put_pixel(x, 32, image::Rgb([60, 60, 60]));
    }
    for y in 31..35 {
        for x in 20..24 {
            fringed.put_pixel(x, y, image::Rgb([150, 100, 100]));
        }
    }
    let cleaned = apply_filter(&fringed, Filter::BwRed);
    let p = cleaned.get_pixel(22, 32);
    assert_eq!(p[0], p[1], "文字上的暗红色色散不应残留红色: {:?}", p);
    assert_eq!(p[1], p[2]);
    assert!(p[0] < 120, "文字笔画应保持为深色: {:?}", p);

    // 问题二：绿色背景纸上的紫色字迹，红通道对比度低但绿色通道差异大，
    // 最暗通道归一化后应能把文字从彩色背景中分离出来
    let mut green_paper = image::RgbImage::from_pixel(65, 65, image::Rgb([200, 228, 205]));
    for x in 10..55 {
        green_paper.put_pixel(x, 32, image::Rgb([150, 105, 160]));
    }
    let filtered = apply_filter(&green_paper, Filter::BwRed);
    assert!(
        filtered.get_pixel(20, 32)[0] < 120,
        "彩色背景上的文字应清晰变黑: {:?}",
        filtered.get_pixel(20, 32)
    );
    assert!(
        filtered.get_pixel(5, 5)[0] > 200,
        "绿色纸面应归一为白色: {:?}",
        filtered.get_pixel(5, 5)
    );
    let paper_px = filtered.get_pixel(5, 5);
    assert_eq!(paper_px[0], paper_px[1], "绿色纸面不能被误判为印章");
    assert_eq!(paper_px[1], paper_px[2]);
}

#[test]
fn test_bw_document_contrast_noise_and_edges() {
    let mut img = image::RgbImage::from_pixel(81, 81, image::Rgb([235, 235, 235]));
    // 低对比细线（模拟褪色打印/铅笔字）
    for x in 12..69 {
        img.put_pixel(x, 40, image::Rgb([205, 205, 205]));
    }
    // 小块短笔画（模拟小字号）
    for y in 50..53 {
        for x in 30..34 {
            img.put_pixel(x, y, image::Rgb([210, 210, 210]));
        }
    }
    // 孤立深色噪点
    for (x, y) in [(5u32, 5u32), (70, 10), (10, 70), (75, 70), (20, 15)] {
        img.put_pixel(x, y, image::Rgb([120, 120, 120]));
    }

    let out = apply_filter(&img, Filter::Bw);
    assert!(
        out.get_pixel(40, 40)[0] < 40,
        "低对比细线应增强为黑字: {:?}",
        out.get_pixel(40, 40)
    );
    assert!(
        out.get_pixel(32, 51)[0] < 60,
        "小字号短笔画应保持完整: {:?}",
        out.get_pixel(32, 51)
    );
    assert!(
        out.get_pixel(40, 39)[0] > 220,
        "笔画外应干净归白: {:?}",
        out.get_pixel(40, 39)
    );
    assert!(
        out.get_pixel(2, 2)[0] > 240,
        "纸面应归一为纯白: {:?}",
        out.get_pixel(2, 2)
    );
    for (x, y) in [(5u32, 5u32), (70, 10), (10, 70), (75, 70), (20, 15)] {
        assert!(
            out.get_pixel(x, y)[0] > 200,
            "孤立噪点应被抑制: ({},{}) {:?}",
            x,
            y,
            out.get_pixel(x, y)
        );
    }
}

#[test]
fn test_bw_red_no_black_edge_around_dark_red_text() {
    // 深红标题笔画在绿/蓝通道上远暗于纸面，旧算法会把它当黑字，产生黑边/黑芯
    let mut img = image::RgbImage::from_pixel(81, 81, image::Rgb([255, 255, 255]));
    for y in 28..52 {
        for x in 14..67 {
            let edge = x < 16 || x >= 65 || y < 30 || y >= 50;
            let color = if edge {
                image::Rgb([205, 150, 150]) // 抗锯齿浅红过渡带
            } else {
                image::Rgb([145, 48, 48])   // 深红墨迹
            };
            img.put_pixel(x, y, color);
        }
    }
    let out = apply_filter(&img, Filter::BwRed);

    assert_eq!(
        out.get_pixel(40, 40),
        &image::Rgb([255, 0, 0]),
        "深红文字核心应保持纯红"
    );
    // 核心外 1px 的浅红过渡带：必须偏红且不能出现黑色描边
    for y in 30..50 {
        for x in [15usize, 65] {
            let p = out.get_pixel(x as u32, y);
            assert!(p[0] > p[1], "红字边缘应偏红: {:?}", p);
            assert!(p[0] > 200, "红字边缘不能出现黑色轮廓: {:?}", p);
        }
    }
    // 笔画内部不能有被误判成黑字的像素
    for y in 31..49 {
        for x in 17..64 {
            let p = out.get_pixel(x, y);
            assert_eq!(p[0], 255, "红字内部不应残留黑色像素: {:?}", p);
        }
    }
}

#[test]
fn test_store_full_workflow() {
    let root = std::env::temp_dir().join(format!("sk_test_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    let store = Store::open(&root).unwrap();

    let doc = store.create_doc("测试合同").unwrap();
    let (img, _) = synth_photo();
    let bytes = jpeg_bytes(&img);
    let p1 = store.add_page(&doc.id, &bytes).unwrap();
    let p2 = store.add_page(&doc.id, &bytes).unwrap();
    assert_eq!(p1.meta.filter, "bw_red");
    assert_eq!(p2.meta.filter, "bw_red");
    assert!(p1.detection_confidence.is_some());
    // 角点已做亚像素精化，JPEG 重编码的微小像素差异会带来亚像素级抖动，用容差比较
    let redetected = store.detect_page(&doc.id, &p1.meta.id).unwrap();
    let max_diff = p1
        .quad
        .iter()
        .zip(redetected.iter())
        .map(|(a, b)| (a[0] - b[0]).abs().max((a[1] - b[1]).abs()))
        .fold(0.0f32, f32::max);
    assert!(
        max_diff < 1.5,
        "首次导入检测应与编辑器重新检测得到一致边框（偏差 {}px）",
        max_diff
    );
    assert!(std::path::Path::new(&p1.work).exists());
    assert!(std::path::Path::new(&p1.thumb).exists());
    assert!(p1.work_width > 0);

    let full_area = (img.width() * img.height()) as f32;
    let quad_area = scanking_core::geometry::polygon_area(&p1.quad.to_vec());
    assert!(quad_area < full_area * 0.75, "检测到的区域不应是整幅图");

    let list = store.list_docs().unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].page_count, 2);
    assert_eq!(store.search_docs("合同").unwrap().len(), 1);
    assert_eq!(store.search_docs("不存在的词").unwrap().len(), 0);

    let info = store.set_filter(&doc.id, &p1.meta.id, "bw").unwrap();
    assert_eq!(info.meta.filter, "bw");

    let params = BwParams::high_contrast();
    let info = store
        .set_filter_with_params(&doc.id, &p1.meta.id, "bw", Some(params))
        .unwrap();
    assert_eq!(info.meta.bw_params, Some(params));
    let (original, filtered) = store
        .preview_filter(&doc.id, &p1.meta.id, "bw", params)
        .unwrap();
    assert!(!original.is_empty() && !filtered.is_empty(), "实时预览应返回 JPEG 字节");

    let updated = store
        .set_filters(
            &doc.id,
            &[p1.meta.id.clone(), p2.meta.id.clone()],
            "bw_red",
        )
        .unwrap();
    assert_eq!(updated.len(), 2);
    assert!(updated.iter().all(|page| page.meta.filter == "bw_red"));
    assert!(store
        .set_filters(&doc.id, &[p1.meta.id.clone(), p1.meta.id.clone()], "original")
        .is_err());
    assert!(store
        .set_filters(&doc.id, &[p1.meta.id.clone()], "unknown")
        .is_err());

    let manual = [[100.0f32, 100.0], [900.0, 120.0], [880.0, 700.0], [90.0, 680.0]];
    let info = store.set_geometry(&doc.id, &p1.meta.id, Some(manual), 1).unwrap();
    assert_eq!(info.meta.rotation, 1);

    store.save_ocr_text(&doc.id, &p1.meta.id, "识别出的文字ABC").unwrap();
    assert!(store.doc_ocr_text(&doc.id).unwrap().contains("ABC"));
    assert_eq!(store.search_docs("识别出").unwrap().len(), 1);

    let before = store.get_doc(&doc.id).unwrap().pages.len();
    let composed = store.idcard_compose(&doc.id, &p1.meta.id, &p2.meta.id).unwrap();
    assert_eq!(store.get_doc(&doc.id).unwrap().pages.len(), before + 1);
    assert!(composed.work_width > 0);

    let doc_meta = store.get_doc(&doc.id).unwrap();
    let mut ids: Vec<String> = doc_meta.pages.iter().map(|p| p.id.clone()).collect();
    ids.reverse();
    store.reorder_pages(&doc.id, &ids).unwrap();
    assert_eq!(store.get_doc(&doc.id).unwrap().pages[0].id, ids[0]);

    for mode in ["fit", "a4"] {
        let pdf_path = store.export_pdf(&doc.id, mode, 85).unwrap();
        let data = std::fs::read(&pdf_path).unwrap();
        assert!(data.starts_with(b"%PDF"));
        assert!(data.len() > 1000);
    }

    let target = store.create_doc("归档文档").unwrap();
    store
        .save_ocr_text(&doc.id, &p2.meta.id, "需要保留的识别文本")
        .unwrap();
    let pending = store.add_page_pending(&doc.id, &bytes).unwrap();
    assert!(store
        .move_page(&doc.id, &target.id, &pending.meta.id)
        .is_err());
    assert_eq!(store.get_doc(&doc.id).unwrap().pages.len(), 4);

    let source_page_dirs = [&p1, &p2].map(|page| std::path::Path::new(&page.work)
        .parent()
        .unwrap()
        .to_path_buf());
    store
        .move_pages(
            &doc.id,
            &target.id,
            &[p1.meta.id.clone(), p2.meta.id.clone()],
        )
        .unwrap();
    assert!(source_page_dirs.iter().all(|dir| !dir.exists()));
    assert_eq!(store.get_doc(&doc.id).unwrap().pages.len(), 2);
    let moved_doc = store.get_doc(&target.id).unwrap();
    assert_eq!(moved_doc.pages.len(), 2);
    assert_eq!(moved_doc.pages[0].id, p2.meta.id);
    assert_eq!(moved_doc.pages[1].id, p1.meta.id);
    assert_eq!(
        store.get_ocr_text(&target.id, &p2.meta.id).as_deref(),
        Some("需要保留的识别文本")
    );
    assert!(std::path::Path::new(&store.page_info(&target.id, &p1.meta.id).unwrap().work).exists());
    assert!(store
        .move_page(&target.id, &target.id, &p2.meta.id)
        .is_err());

    store.delete_page(&target.id, &p2.meta.id).unwrap();
    store.delete_doc(&target.id).unwrap();
    store.delete_doc(&doc.id).unwrap();
    assert_eq!(store.list_docs().unwrap().len(), 0);

    let _ = std::fs::remove_dir_all(&root);
}

/// 生成一份 PDF 留在临时目录，供外部工具（pypdf 等）二次校验
#[test]
fn test_pdf_sample_for_external_check() {
    use scanking_core::pdf::{build_pdf, PageMode, PdfPage};
    let (img, truth) = synth_photo();
    let warped = warp_quad(&img, order_quad(truth));
    let enhanced = apply_filter(&warped, Filter::Enhance);
    let make = |i: &RgbImage| PdfPage { jpeg: jpeg_bytes(i), width: i.width(), height: i.height() };
    let pdf = build_pdf(&[make(&warped), make(&enhanced)], PageMode::A4).unwrap();
    std::fs::write(std::env::temp_dir().join("sk_sample.pdf"), pdf).unwrap();
}

#[test]
fn test_rename_and_tags() {
    let root = std::env::temp_dir().join(format!("sk_test2_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    let store = Store::open(&root).unwrap();
    let doc = store.create_doc("").unwrap();
    assert!(!doc.title.is_empty(), "空标题应自动生成");
    store.rename_doc(&doc.id, "发票 2026").unwrap();
    store.set_tags(&doc.id, vec!["报销".into(), "7月".into()]).unwrap();
    let list = store.list_docs().unwrap();
    assert_eq!(list[0].title, "发票 2026");
    assert_eq!(store.search_docs("报销").unwrap().len(), 1);
    let _ = std::fs::remove_dir_all(&root);
}
