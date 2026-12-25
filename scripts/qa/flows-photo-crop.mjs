/**
 * Profile photo: after choosing a picture an editor opens (move, zoom, rotate, flip, brightness, contrast);
 * what is uploaded is the adjusted 512 x 512 picture.
 *
 *   PGRST=http://127.0.0.1:3199 node scripts/qa/flows-photo-crop.mjs
 */
import zlib from "node:zlib";
import { launch, openAs, startServer, stopServer, sql, SHOTS } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };

/** A 600 x 400 picture: left half dark red, right half dark blue. */
function makePng(w, h) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const o = y * (w * 3 + 1) + 1 + x * 3;
      const left = x < w / 2;
      raw[o] = left ? 150 : 40; raw[o + 1] = 40; raw[o + 2] = left ? 40 : 150;
    }
  }
  const chunk = (type, data) => {
    const t = Buffer.from(type); const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(Buffer.concat([t, data])) >>> 0);
    return Buffer.concat([len, t, data, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
/** width x height of a JPEG, read from its header. */
function jpegSize(buf) {
  const i = buf.indexOf(Buffer.from([0xff, 0xc0])) >= 0 ? buf.indexOf(Buffer.from([0xff, 0xc0])) : buf.indexOf(Buffer.from([0xff, 0xc2]));
  return i < 0 ? null : { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
}

startServer(4203);
const browser = await launch();
const uploads = [];
try {
  const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base: "http://localhost:4203" });
  await pg.route("**/storage/v1/object/**", async (route) => {
    const req = route.request();
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (["POST", "PUT"].includes(req.method()) && /profile-images/.test(req.url()) && !/\/sign\//.test(req.url())) uploads.push({ url: req.url(), body: req.postDataBuffer() });
    return route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({ Key: "profile-images/x", signedURL: "/x" }) });
  });
  const file = { name: "holiday.png", mimeType: "image/png", buffer: makePng(600, 400) };
  const pixel = (fx, fy) => pg.getByTestId("crop-stage").locator("canvas").evaluate((c, p) => {
    const d = c.getContext("2d").getImageData(Math.round(c.width * p[0]), Math.round(c.height * p[1]), 1, 1).data; return [d[0], d[1], d[2]];
  }, [fx, fy]);
  const isRed = (p) => p[0] > 100 && p[2] < 90, isBlue = (p) => p[2] > 100 && p[0] < 90;

  await go("/profile", 3500);
  const pick = async () => { const fc = pg.waitForEvent("filechooser"); await pg.getByRole("button", { name: "Change photo" }).click(); await (await fc).setFiles(file); await pg.waitForTimeout(700); };

  // ── opens the editor ──
  await pick();
  say(await pg.getByRole("dialog").filter({ hasText: "Adjust your photo" }).count() === 1 && await pg.getByTestId("crop-stage").count() === 1, "choosing a photo opens the 'Adjust your photo' editor instead of uploading straight away");
  say(uploads.length === 0, "nothing is uploaded yet");
  const labels = (await pg.getByRole("dialog").innerText()).replace(/\s+/g, " ");
  say(/Rotate left/.test(labels) && /Rotate right/.test(labels) && /Flip/.test(labels) && /Brightness/.test(labels) && /Contrast/.test(labels) && /Zoom/.test(labels), "the editor offers zoom, rotate left/right, flip, brightness and contrast");
  say(isRed(await pixel(0.25, 0.5)) && isBlue(await pixel(0.75, 0.5)), "the preview shows the picture (red left, blue right)");
  await pg.screenshot({ path: SHOTS + "crop-open.png" });

  // ── adjustments change the picture ──
  await pg.getByRole("button", { name: "Flip" }).click(); await pg.waitForTimeout(250);
  say(isBlue(await pixel(0.25, 0.5)) && isRed(await pixel(0.75, 0.5)), "Flip mirrors the picture");
  await pg.getByRole("button", { name: "Flip" }).click(); await pg.waitForTimeout(150);
  await pg.getByRole("button", { name: "Rotate right" }).click(); await pg.waitForTimeout(250);
  say(isRed(await pixel(0.5, 0.25)) && isBlue(await pixel(0.5, 0.75)), "Rotate right turns it a quarter turn");
  await pg.getByRole("button", { name: "Reset" }).click(); await pg.waitForTimeout(250);
  say(isRed(await pixel(0.25, 0.5)), "Reset puts everything back");
  const before = await pixel(0.25, 0.5);
  await pg.getByLabel("Brightness", { exact: true }).fill("150"); await pg.waitForTimeout(250);
  const after = await pixel(0.25, 0.5);
  say(after[0] > before[0] + 30, `Brightness lightens the picture (red ${before[0]} → ${after[0]})`);
  await pg.getByRole("button", { name: "Reset" }).click(); await pg.waitForTimeout(150);

  // zoom + drag
  await pg.getByLabel("Zoom", { exact: true }).fill("2"); await pg.waitForTimeout(250);
  say(isBlue(await pixel(0.75, 0.5)), "zoomed in, the right side of the stage is still blue");
  const box = await pg.getByTestId("crop-stage").boundingBox();
  await pg.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await pg.mouse.down();
  await pg.mouse.move(box.x + box.width / 2 + 100, box.y + box.height / 2, { steps: 6 }); await pg.mouse.up(); await pg.waitForTimeout(250);
  say(isRed(await pixel(0.75, 0.5)), "dragging the photo moves it (the right side is now red)");
  await pg.screenshot({ path: SHOTS + "crop-adjusted.png" });

  // ── Cancel uploads nothing ──
  await pg.getByRole("button", { name: "Cancel" }).click(); await pg.waitForTimeout(500);
  say(uploads.length === 0 && await pg.getByTestId("crop-stage").count() === 0, "Cancel closes the editor and uploads nothing");

  // ── Use this photo uploads the adjusted 512 x 512 picture ──
  await pick();
  await pg.getByLabel("Zoom", { exact: true }).fill("1.5");
  await pg.getByRole("button", { name: "Use this photo" }).click(); await pg.waitForTimeout(3000);
  say(uploads.length === 1, `exactly one file is uploaded (${uploads.length})`);
  const up = uploads[0];
  const body = up?.body ?? Buffer.alloc(0);
  const dims = jpegSize(body);
  say(body.includes(Buffer.from([0xff, 0xd8, 0xff])) && dims?.w === 512 && dims?.h === 512, `what is uploaded is a 512 × 512 JPEG (${dims ? dims.w + "×" + dims.h : "not a JPEG"}, ${Math.round(body.length / 1024)} KB, from a ${Math.round(file.buffer.length / 1024)} KB original)`);
  say(/avatar-\d+\.jpg/.test(up?.url ?? ""), "it is saved under a fresh file name, so the old picture is not shown from the browser's cache");
  const path = sql("select avatar_path from users where email = 'superadmin@borofirst.test'");
  say(/\/avatar-\d+\.jpg$/.test(path), `the profile points to the new picture (${path})`);
  say(await pg.getByTestId("crop-stage").count() === 0, "the editor closes after saving");

  // ── a file that is not a picture never reaches the editor ──
  const fc2 = pg.waitForEvent("filechooser"); await pg.getByRole("button", { name: "Change photo" }).click();
  await (await fc2).setFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") }); await pg.waitForTimeout(600);
  say(await pg.getByTestId("crop-stage").count() === 0, "a file that is not a picture does not open the editor");
} catch (e) {
  say(false, String(e.message).split("\n").slice(0, 3).join(" "));
} finally {
  try { sql("update users set avatar_path = null where email = 'superadmin@borofirst.test'"); } catch {}
  await browser.close(); stopServer();
}
const bad = results.filter((r) => !r).length;
console.log(`\n${results.length - bad} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
