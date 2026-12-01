'use strict';
const list = document.getElementById('checks');
const output = document.getElementById('report');
const summary = document.getElementById('summary');
const report = {
  checkedAt: new Date().toISOString(),
  browser: navigator.userAgent,
  hardwareConcurrency: navigator.hardwareConcurrency,
  deviceMemoryGB: navigator.deviceMemory || 'not reported',
};
const results = [];

function add(name, status, detail) {
  results.push({ name, status });
  const li = document.createElement('li');
  li.className = status;
  const icon = { ok: '✓', bad: '✕', warn: '!', pending: '…' }[status];
  li.innerHTML = '<span class="icon" aria-hidden="true"></span><span class="name"></span><span class="detail"></span>';
  li.children[0].textContent = icon;
  li.children[1].textContent = name + (status === 'ok' ? '' : status === 'bad' ? ' — failed' : ' — warning');
  li.children[2].textContent = detail;
  list.appendChild(li);
}

// Minimal module declaring a shared 64-bit memory (memory64 + threads).
const MEMORY64_MODULE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 5, 4, 1, 7, 0, 1]);

async function run() {
  report.secureContext = isSecureContext;
  add('Secure context (HTTPS)', isSecureContext ? 'ok' : 'bad',
    isSecureContext ? 'Page is served over HTTPS or localhost.' : 'WebGPU and shared memory require HTTPS or localhost.');

  report.crossOriginIsolated = window.crossOriginIsolated;
  report.sharedArrayBuffer = typeof SharedArrayBuffer !== 'undefined';
  const shared = report.crossOriginIsolated && report.sharedArrayBuffer;
  add('Shared memory (SharedArrayBuffer)', shared ? 'ok' : 'bad',
    shared ? 'Cross-origin isolated; threads can share memory.' : 'Not cross-origin isolated. Reload once, and open the page outside embedded browsers.');

  report.wasm = typeof WebAssembly !== 'undefined';
  report.wasmMemory64 = report.wasm && WebAssembly.validate(MEMORY64_MODULE);
  add('WebAssembly memory64', report.wasmMemory64 ? 'ok' : 'bad',
    report.wasmMemory64 ? 'Shared 64-bit WebAssembly memory is supported.' : 'This browser cannot validate a shared 64-bit memory module. Update the browser.');

  report.offscreenCanvas = typeof OffscreenCanvas !== 'undefined';
  add('OffscreenCanvas', report.offscreenCanvas ? 'ok' : 'bad',
    report.offscreenCanvas ? 'Rendering from workers is available.' : 'Worker rendering is unavailable in this browser.');

  try {
    const estimate = await navigator.storage?.estimate();
    report.storagePersisted = await navigator.storage?.persisted();
    if (estimate) {
      report.storageUsageMB = Math.round(estimate.usage / 1048576);
      report.storageQuotaMB = Math.round(estimate.quota / 1048576);
      const gb = estimate.quota / 1024 ** 3;
      add('Storage quota', gb >= 2 ? 'ok' : 'warn', `About ${gb.toFixed(1)} GB available to this site${report.storagePersisted ? ' (persistent)' : ''}.`);
    } else add('Storage quota', 'warn', 'The browser did not report a storage estimate.');
  } catch { add('Storage quota', 'warn', 'Storage estimate unavailable.'); }

  let device;
  try {
    if (!navigator.gpu) {
      add('WebGPU', 'bad', 'navigator.gpu is missing. Enable graphics acceleration and update the browser.');
      return;
    }
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) {
      add('WebGPU', 'bad', 'No adapter returned. Check chrome://gpu or edge://gpu.');
      return;
    }
    const info = adapter.info || {};
    report.adapter = { vendor: info.vendor, architecture: info.architecture, description: info.description };
    report.features = [...adapter.features].sort();
    report.limits = Object.fromEntries(['maxBufferSize', 'maxStorageBufferBindingSize', 'maxTextureDimension2D', 'maxComputeWorkgroupStorageSize']
      .map(k => [k, adapter.limits[k]]));
    device = await adapter.requestDevice();
    const label = [info.vendor, info.architecture, info.description].filter(Boolean).join(' · ') || 'adapter details not reported';
    add('WebGPU', 'ok', `Device created (${label}).`);
    const bc = adapter.features.has('texture-compression-bc');
    add('BC texture compression', bc ? 'ok' : 'warn',
      bc ? 'Desktop-class compressed textures are supported.' : 'Not supported; apps shipping only BC textures cannot render here.');
    const bufGB = adapter.limits.maxBufferSize / 1024 ** 3;
    add('Max GPU buffer size', bufGB >= 1 ? 'ok' : 'warn', `${bufGB.toFixed(2)} GB per buffer.`);
  } catch (error) {
    report.webgpuError = error.message;
    add('WebGPU', 'bad', error.message);
  } finally { device?.destroy(); }
}

run().finally(() => {
  output.textContent = JSON.stringify(report, null, 2);
  const failed = results.filter(r => r.status === 'bad').length;
  const warned = results.filter(r => r.status === 'warn').length;
  summary.className = failed ? 'bad' : 'ok';
  summary.textContent = failed
    ? `${failed} required check${failed > 1 ? 's' : ''} failed. See the details and troubleshooting below.`
    : `All required checks passed${warned ? ` (${warned} warning${warned > 1 ? 's' : ''})` : ''}. Actual performance still depends on your GPU, drivers and memory.`;
});

document.getElementById('copy').addEventListener('click', async () => {
  const button = document.getElementById('copy');
  try { await navigator.clipboard.writeText(output.textContent); button.textContent = 'Copied'; }
  catch { button.textContent = 'Select and copy the report above'; }
});
