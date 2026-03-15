// ─────────────────────────────────────────────
//  CONFIG — paste your Geomi API key here
// ─────────────────────────────────────────────
const SHELBY_API_KEY  = 'YOUR_GEOMI_API_KEY_HERE';
const SHELBY_BASE_URL = 'https://api.shelbynet.shelby.xyz/shelby';
const APT_FAUCET_URL  = 'https://faucet.shelbynet.shelby.xyz';
const SUSD_FAUCET_URL = 'https://docs.shelby.xyz/tools/wallets/petra-setup#shelbyusd-faucet';

// ─────────────────────────────────────────────
//  DOM REFERENCES
// ─────────────────────────────────────────────
const connectBtn      = document.getElementById('connect-btn');
const disconnectBtn   = document.getElementById('disconnect-btn');
const walletDisconn   = document.getElementById('wallet-disconnected');
const walletConn      = document.getElementById('wallet-connected');
const walletAddressEl = document.getElementById('wallet-address');
const balApt          = document.getElementById('bal-apt');
const balSusd         = document.getElementById('bal-susd');
const checkWallet     = document.getElementById('check-wallet');
const stepFaucet      = document.getElementById('step-faucet');
const faucetAptBtn    = document.getElementById('faucet-apt-btn');
const faucetSusdBtn   = document.getElementById('faucet-susd-btn');
const faucetStatus    = document.getElementById('faucet-status');
const checkFaucet     = document.getElementById('check-faucet');
const stepUpload      = document.getElementById('step-upload');
const dropZone        = document.getElementById('drop-zone');
const fileInput       = document.getElementById('file-input');
const filePreview     = document.getElementById('file-preview');
const fileNameEl      = document.getElementById('file-name');
const fileSizeEl      = document.getElementById('file-size');
const clearFileBtn    = document.getElementById('clear-file');
const uploadBtn       = document.getElementById('upload-btn');
const uploadStatus    = document.getElementById('upload-status');
const resultsSection  = document.getElementById('results-section');
const resultsList     = document.getElementById('results-list');

// ─────────────────────────────────────────────
//  STATE
// ─────────────────────────────────────────────
let walletAddress = null;
let petraWallet   = null;   // the discovered wallet object
let selectedFile  = null;

// ─────────────────────────────────────────────
//  AIP-62 WALLET STANDARD DISCOVERY
//  Proper implementation: listen for register
//  events AND fire app-ready for already-loaded wallets
// ─────────────────────────────────────────────
const registeredWallets = [];

// 1. Listen for wallets that register AFTER our app loads
window.addEventListener('wallet-standard:register-wallet', (event) => {
  const wallet = event.detail;
  if (wallet && !registeredWallets.includes(wallet)) {
    registeredWallets.push(wallet);
  }
});

// 2. Fire app-ready to catch wallets that registered BEFORE our app loaded
//    The callback receives each already-registered wallet
window.dispatchEvent(
  new CustomEvent('wallet-standard:app-ready', {
    detail: {
      register(wallet) {
        if (wallet && !registeredWallets.includes(wallet)) {
          registeredWallets.push(wallet);
        }
      },
    },
    bubbles: true,
    cancelable: false,
  })
);

function findPetra() {
  return registeredWallets.find((w) =>
    w.name?.toLowerCase().includes('petra')
  );
}

// ─────────────────────────────────────────────
//  WALLET — Connect
// ─────────────────────────────────────────────
connectBtn.addEventListener('click', async () => {
  connectBtn.textContent = 'Looking for Petra...';
  connectBtn.disabled = true;

  // Give Petra up to 800ms to inject if not yet registered
  let attempts = 0;
  while (!findPetra() && attempts < 8) {
    await new Promise((r) => setTimeout(r, 100));
    attempts++;
  }

  petraWallet = findPetra();

  if (!petraWallet) {
    connectBtn.textContent = '◈ Connect Petra Wallet';
    connectBtn.disabled = false;
    alert(
      'Petra wallet not detected.\n\n' +
      'Make sure:\n' +
      '1. Petra extension is installed (petra.app)\n' +
      '2. The extension is enabled in your browser\n' +
      '3. You are on http://localhost (not file://)\n' +
      '4. Try refreshing the page'
    );
    return;
  }

  connectBtn.textContent = 'Connecting...';

  try {
    // AIP-62: call the connect feature
    const connectFn =
      petraWallet.features?.['aptos:connect']?.connect ||
      petraWallet.features?.['standard:connect']?.connect;

    if (!connectFn) throw new Error('Petra found but connect feature missing.');

    const result = await connectFn({ silent: false });

    // Result shape: { accounts: [{ address, publicKey, ... }] }
    const accounts = result?.accounts ?? (Array.isArray(result) ? result : [result]);
    const account  = accounts[0];

    if (!account?.address) throw new Error('No address returned from wallet.');

    walletAddress = account.address.toString();
    onWalletConnected();
  } catch (err) {
    connectBtn.textContent = '◈ Connect Petra Wallet';
    connectBtn.disabled = false;
    const msg = err?.message ?? String(err);
    if (!msg.includes('4001') && !msg.toLowerCase().includes('reject')) {
      console.error(err);
      alert('Connection failed: ' + msg);
    }
  }
});

// ─────────────────────────────────────────────
//  WALLET — Disconnect
// ─────────────────────────────────────────────
disconnectBtn.addEventListener('click', async () => {
  try {
    const disconnectFn =
      petraWallet?.features?.['aptos:disconnect']?.disconnect ||
      petraWallet?.features?.['standard:disconnect']?.disconnect;
    if (disconnectFn) await disconnectFn();
  } catch (_) {}
  onWalletDisconnected();
});

function onWalletConnected() {
  walletAddressEl.textContent = shortenAddress(walletAddress);
  walletAddressEl.title = walletAddress;
  walletDisconn.classList.add('hidden');
  walletConn.classList.remove('hidden');
  checkWallet.classList.add('visible');
  stepFaucet.classList.remove('locked');
  loadBalances();
}

function onWalletDisconnected() {
  walletAddress = null;
  petraWallet   = null;
  selectedFile  = null;
  walletDisconn.classList.remove('hidden');
  walletConn.classList.add('hidden');
  checkWallet.classList.remove('visible');
  checkFaucet.classList.remove('visible');
  stepFaucet.classList.add('locked');
  stepUpload.classList.add('locked');
  connectBtn.textContent = '◈ Connect Petra Wallet';
  connectBtn.disabled = false;
}

// ─────────────────────────────────────────────
//  BALANCES
// ─────────────────────────────────────────────
async function loadBalances() {
  try {
    const res = await fetch(
      `https://api.shelbynet.shelby.xyz/v1/accounts/${walletAddress}/resources`
    );
    if (!res.ok) throw new Error();
    const resources = await res.json();

    const aptRes = resources.find(
      (r) => r.type === '0x1::coin::CoinStore<0x1::aptos_coin::AptosCoin>'
    );
    balApt.textContent = aptRes
      ? (parseInt(aptRes.data?.coin?.value || '0') / 1e8).toFixed(4) + ' APT'
      : '0 APT';

    const susdRes = resources.find(
      (r) => r.type?.includes('CoinStore') && r.type?.includes('shelbyusd')
    );
    balSusd.textContent = susdRes
      ? (parseInt(susdRes.data?.coin?.value || '0') / 1e6).toFixed(4) + ' SUSD'
      : '0 SUSD';
  } catch (_) {
    balApt.textContent  = '—';
    balSusd.textContent = '—';
  }
}

// ─────────────────────────────────────────────
//  FAUCET
// ─────────────────────────────────────────────
faucetAptBtn.addEventListener('click', async () => {
  if (!walletAddress) return;
  showStatus(faucetStatus, '⏳ Requesting APT from faucet...', 'loading');
  faucetAptBtn.disabled = true;
  try {
    const res = await fetch(
      `${APT_FAUCET_URL}/mint?amount=100000000&address=${walletAddress}`,
      { method: 'POST' }
    );
    if (!res.ok) throw new Error(`Status ${res.status}`);
    showStatus(faucetStatus, '✅ APT tokens sent! Wait a few seconds then check your balance.', 'success');
    checkFaucet.classList.add('visible');
    stepUpload.classList.remove('locked');
    setTimeout(loadBalances, 4000);
  } catch (err) {
    showStatus(faucetStatus, `⚠️ APT faucet failed (${err.message}). Try manually: https://docs.shelby.xyz/apis/faucet/aptos`, 'warn');
  } finally {
    faucetAptBtn.disabled = false;
  }
});

faucetSusdBtn.addEventListener('click', () => {
  showStatus(faucetStatus, '🔗 ShelbyUSD needs Google sign-in. Opening faucet — paste your address and click Fund.', 'warn');
  window.open(SUSD_FAUCET_URL, '_blank');
  setTimeout(() => {
    checkFaucet.classList.add('visible');
    stepUpload.classList.remove('locked');
  }, 1500);
});

// ─────────────────────────────────────────────
//  FILE SELECTION
// ─────────────────────────────────────────────
fileInput.addEventListener('change', (e) => setFile(e.target.files[0]));
dropZone.addEventListener('click', () => fileInput.click());
dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('drag-over'); });
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropZone.classList.remove('drag-over');
  setFile(e.dataTransfer.files[0]);
});
clearFileBtn.addEventListener('click', () => {
  selectedFile = null;
  fileInput.value = '';
  filePreview.classList.add('hidden');
  dropZone.classList.remove('hidden');
  uploadBtn.disabled = true;
  hideStatus(uploadStatus);
});

function setFile(file) {
  if (!file) return;
  selectedFile = file;
  fileNameEl.textContent = file.name;
  fileSizeEl.textContent = formatSize(file.size);
  const icon = filePreview.querySelector('.file-icon');
  const t = file.type;
  if (t.startsWith('image/'))       icon.textContent = '🖼️';
  else if (t === 'application/pdf') icon.textContent = '📑';
  else if (t.startsWith('video/'))  icon.textContent = '🎬';
  else if (t.startsWith('audio/'))  icon.textContent = '🎵';
  else                               icon.textContent = '📄';
  dropZone.classList.add('hidden');
  filePreview.classList.remove('hidden');
  uploadBtn.disabled = false;
  hideStatus(uploadStatus);
}

// ─────────────────────────────────────────────
//  UPLOAD
// ─────────────────────────────────────────────
uploadBtn.addEventListener('click', async () => {
  if (!selectedFile || !walletAddress) return;
  uploadBtn.disabled = true;
  showStatus(uploadStatus, `⏳ Uploading "${selectedFile.name}" to Shelby network...`, 'loading');

  try {
    const arrayBuffer = await selectedFile.arrayBuffer();
    const safeName = selectedFile.name
      .replace(/\s+/g, '_')
      .replace(/[^a-zA-Z0-9._-]/g, '');
    const uploadUrl = `${SHELBY_BASE_URL}/v1/blobs/${walletAddress}/${safeName}`;

    const headers = {
      'Content-Length': String(arrayBuffer.byteLength),
      'Content-Type': selectedFile.type || 'application/octet-stream',
    };
    if (SHELBY_API_KEY !== 'YOUR_GEOMI_API_KEY_HERE') {
      headers['Authorization'] = `Bearer ${SHELBY_API_KEY}`;
    }

    const res = await fetch(uploadUrl, { method: 'PUT', headers, body: arrayBuffer });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Server returned ${res.status}${errText ? ': ' + errText : ''}`);
    }

    const blobUrl = `${SHELBY_BASE_URL}/v1/blobs/${walletAddress}/${safeName}`;
    showStatus(uploadStatus, '✅ Upload successful!', 'success');
    addResult(selectedFile.name, selectedFile.size, blobUrl, safeName);

    selectedFile = null;
    fileInput.value = '';
    filePreview.classList.add('hidden');
    dropZone.classList.remove('hidden');
    uploadBtn.disabled = true;
    setTimeout(loadBalances, 3000);
  } catch (err) {
    console.error('Upload error:', err);
    showStatus(uploadStatus, `❌ Upload failed: ${err.message}`, 'error');
    uploadBtn.disabled = false;
  }
});

// ─────────────────────────────────────────────
//  RESULTS
// ─────────────────────────────────────────────
function addResult(name, size, url, blobName) {
  resultsSection.classList.remove('hidden');
  const li = document.createElement('li');
  li.innerHTML = `
    <span class="res-name">${escapeHtml(name)}</span>
    <span class="res-size">${formatSize(size)} · ${new Date().toLocaleTimeString()}</span>
    <a href="${escapeHtml(url)}" target="_blank" rel="noopener">🔗 ${escapeHtml(url)}</a>
    <span class="label">Blob: <span class="mono">${escapeHtml(blobName)}</span></span>
  `;
  resultsList.prepend(li);
}

// ─────────────────────────────────────────────
//  AUTO-RECONNECT on page load
// ─────────────────────────────────────────────
window.addEventListener('load', async () => {
  // Wait a moment for Petra to inject
  await new Promise((r) => setTimeout(r, 300));

  petraWallet = findPetra();
  if (!petraWallet) return;

  try {
    // Try to silently reconnect if already approved
    const connectFn =
      petraWallet.features?.['aptos:connect']?.connect ||
      petraWallet.features?.['standard:connect']?.connect;
    if (!connectFn) return;

    const result = await connectFn({ silent: true });
    const accounts = result?.accounts ?? (Array.isArray(result) ? result : [result]);
    const account  = accounts?.[0];

    if (account?.address) {
      walletAddress = account.address.toString();
      onWalletConnected();
    }
  } catch (_) {
    // Silent reconnect failing is normal if not previously connected
  }
});

// ─────────────────────────────────────────────
//  HELPERS
// ─────────────────────────────────────────────
function showStatus(el, msg, type) {
  el.textContent = msg;
  el.className = `inline-status ${type}`;
  el.classList.remove('hidden');
}
function hideStatus(el) { el.classList.add('hidden'); }
function formatSize(b) {
  if (b < 1024)    return `${b} B`;
  if (b < 1048576) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1048576).toFixed(1)} MB`;
}
function shortenAddress(a) {
  return a ? a.slice(0, 6) + '...' + a.slice(-4) : '—';
}
function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}