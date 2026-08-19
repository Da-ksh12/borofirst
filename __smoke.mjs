import { chromium } from "playwright";

const browser = await chromium.launch({ args: ["--no-sandbox"] });
const page = await browser.newPage();
const errors = [];
page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
page.on("pageerror", (err) => errors.push("pageerror: " + err.message));

await page.goto("http://localhost:5173/", { waitUntil: "networkidle" });
await page.waitForTimeout(1500);
await page.screenshot({ path: "C:/Users/ADMIN/AppData/Local/Temp/claude/f--borofirst/74d04e06-5a64-4e9b-af2b-a5aac40e706e/scratchpad/landing.png", fullPage: false });

console.log("TITLE:", await page.title());
console.log("ERRORS:", JSON.stringify(errors, null, 2));

await browser.close();
