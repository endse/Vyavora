// Needs an APK built with EXPO_PUBLIC_SHOW_DEMO=true: the shop's app has no demo store or test buttons.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mobileRoot = path.resolve(__dirname, '..');
const apkPath = path.join(
  mobileRoot,
  'android',
  'app',
  'build',
  'outputs',
  'apk',
  'debug',
  'app-debug.apk',
);

const ARTIFACT_DIR =
  process.env.VYAVORA_E2E_ARTIFACT_DIR ||
  'C:\\Users\\Chirag Yadav\\.gemini\\antigravity\\brain\\b6e86125-e909-4b02-aeba-055c74191ff5';
const DEVICE_ID = process.env.ANDROID_SERIAL || '8dfe4899';
const PKG = 'com.vyavora.app';
const ACTIVITY = `${PKG}/.MainActivity`;

function adb(...args) {
  return execFileSync('adb', ['-s', DEVICE_ID, ...args], {
    encoding: 'utf8',
    timeout: 60_000,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function dumpUiXml() {
  adb('shell', 'uiautomator', 'dump', '/sdcard/vyavora-ui.xml');
  return adb('shell', 'cat', '/sdcard/vyavora-ui.xml');
}

function saveScreenshot(filename) {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  const localPath = path.join(ARTIFACT_DIR, filename);
  const remotePath = `/sdcard/${filename}`;
  adb('shell', 'screencap', '-p', remotePath);
  adb('pull', remotePath, localPath);
  console.log(`[android-e2e] saved screenshot: ${localPath}`);
  return localPath;
}

function findNodeCenter(xml, matcher) {
  const nodeRegex = /<node\b[^>]*>/g;
  let match;
  while ((match = nodeRegex.exec(xml)) !== null) {
    const tag = match[0];
    if (matcher(tag)) {
      const boundsMatch = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(tag);
      if (boundsMatch) {
        const x1 = Number(boundsMatch[1]);
        const y1 = Number(boundsMatch[2]);
        const x2 = Number(boundsMatch[3]);
        const y2 = Number(boundsMatch[4]);
        return { x: Math.round((x1 + x2) / 2), y: Math.round((y1 + y2) / 2), tag };
      }
    }
  }
  return null;
}

async function waitForText(pattern, timeoutMs = 15_000, label = String(pattern)) {
  const deadline = Date.now() + timeoutMs;
  let lastXml = '';
  while (Date.now() < deadline) {
    try {
      lastXml = dumpUiXml();
      if (pattern.test(lastXml)) {
        return lastXml;
      }
    } catch (err) {
      // uiautomator occasionally collides during animations
    }
    await sleep(1000);
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label}.\nSnippet: ${lastXml.slice(0, 1200)}`);
}

async function tapButton(contentDesc, textFallback, maxScrolls = 5, maxTapY = 2350) {
  for (let attempt = 0; attempt <= maxScrolls; attempt++) {
    const xml = dumpUiXml();
    const target =
      findNodeCenter(xml, (tag) => tag.includes(`content-desc="${contentDesc}"`)) ||
      findNodeCenter(xml, (tag) => tag.includes(`text="${textFallback}"`));
    if (target && target.y <= maxTapY) {
      console.log(`[android-e2e] tapping ${contentDesc} at (${target.x}, ${target.y})`);
      adb('shell', 'input', 'tap', String(target.x), String(target.y));
      return;
    }
    if (attempt < maxScrolls) {
      adb('shell', 'input', 'swipe', '540', '1800', '540', '700', '350');
      await sleep(500);
    }
  }
  throw new Error(`Could not locate button content-desc="${contentDesc}" or text="${textFallback}" above y=${maxTapY}`);
}

async function main() {
  if (!fs.existsSync(apkPath)) {
    throw new Error(`Debug APK not found at ${apkPath}`);
  }

  console.log(`[android-e2e] checking device ${DEVICE_ID}`);
  const devices = execFileSync('adb', ['devices', '-l'], { encoding: 'utf8' });
  if (!devices.includes(`${DEVICE_ID}`)) {
    throw new Error(`Device ${DEVICE_ID} not connected:\n${devices}`);
  }

  console.log('[android-e2e] setting reverse port forward tcp:3000 -> tcp:3000');
  adb('reverse', 'tcp:3000', 'tcp:3000');

  console.log('[android-e2e] installing APK...');
  const installOut = adb('install', '-r', apkPath);
  console.log(`[android-e2e] install: ${installOut.trim()}`);

  adb('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP');
  adb('logcat', '-c');

  console.log('[android-e2e] launching app...');
  const launchOut = adb('shell', 'am', 'start', '-W', '-S', '-n', ACTIVITY);
  console.log(`[android-e2e] launch: ${launchOut.trim().replace(/\r?\n/g, ' | ')}`);

  console.log('[android-e2e] waiting for Vyavora Mobile + API OK...');
  let xml = await waitForText(/Vyavora Mobile/, 20_000, 'Vyavora Mobile title');
  xml = await waitForText(/API:\s*OK\s*\|\s*DB:\s*UP\s*\|\s*REDIS:\s*UP/i, 15_000, 'API: OK | DB: UP | REDIS: UP');
  saveScreenshot('android-e2e-launch.png');

  console.log('[android-e2e] 0/4 connecting live PostgreSQL store on Home tab...');
  await tapButton('btn-connect-store', 'Launch Live Store', 2, 1920);
  await waitForText(/Sharma General Store/i, 20_000, 'Sharma General Store');
  await sleep(1200);
  // Scroll back to top so the live reference Home screenshot shows the full hero + Adaptive Home + Briefing + KPIs
  adb('shell', 'input', 'swipe', '540', '800', '540', '2000', '350');
  await sleep(500);
  saveScreenshot('android-e2e-home-live.png');

  console.log('[android-e2e] 0a/4 capturing Insights tab (SVG PulseChart)...');
  await tapButton('tab-insights', 'Insights', 0);
  await waitForText(/Business insights/i, 10_000, 'Business insights');
  await sleep(600);
  saveScreenshot('android-e2e-insights.png');

  console.log('[android-e2e] navigating to More tab for native Kotlin + Phase 1/2 E2E...');
  await tapButton('tab-more', 'More', 0);
  xml = await waitForText(/Your business OS|KOTLIN NATIVE/i, 10_000, 'More tab');
  await sleep(500);
  saveScreenshot('android-e2e-more.png');

  console.log('[android-e2e] 0b/4 verifying live Accounting & CoA (21) native sheet...');
  await tapButton('mod-accounting', 'Accounting', 2, 1920);
  await waitForText(/Accounting &amp; CoA|Accounting & CoA|1010/i, 15_000, 'Accounting & CoA sheet');
  await sleep(600);
  saveScreenshot('android-e2e-accounting-sheet.png');
  await tapButton('Done', 'Done', 0);
  await sleep(400);

  console.log('[android-e2e] 0c/4 verifying live Business Switcher sheet...');
  await tapButton('tab-home', 'Home', 0);
  await sleep(400);
  await tapButton('btn-switch-business', 'Sharma General Store', 1, 1920);
  await waitForText(/Business Switcher/i, 10_000, 'Business Switcher sheet');
  await sleep(400);
  await tapButton('Done', 'Done', 0);
  await sleep(400);

  console.log('[android-e2e] returning to More tab for Kotlin + Phase 1/2 E2E...');
  await tapButton('tab-more', 'More', 0);
  await sleep(400);

  console.log('[android-e2e] 1/3 testing native Kotlin VoiceStateMachine...');
  await tapButton('btn-test-voice', 'Test Voice Kotlin');
  await waitForText(/LISTENING \(Kotlin OK\)/i, 10_000, 'LISTENING (Kotlin OK)');

  console.log('[android-e2e] 2/3 testing native Kotlin OfflineStore...');
  await tapButton('btn-queue-offline', 'Queue Offline Kotlin');
  await waitForText(/Pending Offline:\s*1/i, 10_000, 'Pending Offline: 1');

  console.log('[android-e2e] 3/4 running live Phase 1 API + PostgreSQL E2E flow from phone...');
  await tapButton('btn-run-e2e', 'Run Live Phase 1 E2E');
  xml = await waitForText(/E2E PASS:/i, 20_000, 'E2E PASS');
  if (!/CoA=21/i.test(xml) || !/TB Balanced/i.test(xml)) {
    throw new Error(`E2E PASS did not include CoA=21 and TB Balanced`);
  }
  saveScreenshot('android-e2e-verified.png');

  console.log('[android-e2e] 4/4 running live Phase 2 Commerce Core E2E (all 30 actions) from phone...');
  await tapButton('btn-run-phase2-e2e', 'Run Live Phase 2 E2E (30 Actions)', 5, 1920);
  xml = await waitForText(/PHASE 2 PASS:\s*30\/30|PHASE 2 FAIL:/i, 45_000, 'PHASE 2 PASS: 30/30');
  if (/PHASE 2 FAIL:/i.test(xml)) {
    const snippet = xml.match(/PHASE 2 FAIL:[^"]*/i)?.[0] ?? 'Unknown failure';
    saveScreenshot('android-e2e-phase2-fail.png');
    throw new Error(snippet);
  }
  if (!/GRNI=0p/i.test(xml) || !/TB=OK/i.test(xml) || !/BS=OK/i.test(xml)) {
    throw new Error('PHASE 2 PASS missing GRNI=0p, TB=OK, or BS=OK');
  }
  adb('shell', 'input', 'swipe', '540', '1900', '540', '600', '350');
  await sleep(600);
  saveScreenshot('android-e2e-phase2.png');

  console.log('[android-e2e] checking logcat for fatal errors...');
  const logErrors = adb('logcat', '-d', '-s', 'AndroidRuntime:E', 'ReactNativeJS:E');
  if (/FATAL EXCEPTION|TypeError:|ReferenceError:|Unhandled JS Exception/i.test(logErrors)) {
    throw new Error(`Fatal runtime/JS error detected in logcat:\n${logErrors}`);
  }

  console.log('[android-e2e] ALL ON-DEVICE E2E CHECKS PASSED on', DEVICE_ID);
}

main().catch((err) => {
  console.error('[android-e2e] FAILED:', err?.message || err);
  process.exit(1);
});
