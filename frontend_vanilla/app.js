const API_URL = 'http://localhost:8000';

const sourceDrop = document.getElementById('sourceDropZone');
const targetDrop = document.getElementById('targetDropZone');
const sourceInput = document.getElementById('sourceInput');
const targetInput = document.getElementById('targetInput');
const swapBtn = document.getElementById('swapBtn');
const systemStatus = document.getElementById('systemStatus');

// Setup Drag & Drop
function setupDragDrop(zone, input, previewId) {
    zone.addEventListener('click', () => input.click());

    zone.addEventListener('dragover', (e) => {
        e.preventDefault();
        zone.style.borderColor = 'var(--primary-accent)';
    });

    zone.addEventListener('dragleave', () => {
        zone.style.borderColor = 'var(--glass-border)';
    });

    zone.addEventListener('drop', (e) => {
        e.preventDefault();
        zone.style.borderColor = 'var(--glass-border)';
        if (e.dataTransfer.files.length) {
            handleFile(e.dataTransfer.files[0], previewId, input);
        }
    });

    input.addEventListener('change', () => {
        if (input.files.length) {
            handleFile(input.files[0], previewId, input);
        }
    });
}

function handleFile(file, previewId, input) {
    // Manually setting files property if it came from drop is tricky, 
    // so we just rely on visual preview and storing the file object if needed.
    // For input change, it's already set.

    const preview = document.getElementById(previewId);
    const url = URL.createObjectURL(file);

    preview.src = url;
    preview.hidden = false;

    // Enable button if both files present
    checkReady();
}

function checkReady() {
    // Simple check: do both previews have a src?
    const sourceReady = !document.getElementById('sourcePreview').hidden;
    const targetReady = !document.getElementById('targetPreview').hidden;
    swapBtn.disabled = !(sourceReady && targetReady);
}

setupDragDrop(sourceDrop, sourceInput, 'sourcePreview');
setupDragDrop(targetDrop, targetInput, 'targetPreview');

// Check System Status
async function checkStatus() {
    try {
        const res = await fetch(`${API_URL}/system-info`);
        const data = await res.json();
        systemStatus.textContent = `System Ready: ${data.device}`;
        systemStatus.style.color = '#00b894';
        systemStatus.style.borderColor = 'rgba(0, 255, 0, 0.2)';
    } catch (e) {
        systemStatus.textContent = 'Backend Offline';
        systemStatus.style.color = '#ff7675';
        systemStatus.style.borderColor = 'rgba(255, 0, 0, 0.2)';
    }
}

checkStatus();
setInterval(checkStatus, 5000);

// Swap Logic
// Swap Logic handled by startFileSwap and toggles

function resetBtn() {
    swapBtn.disabled = false;
    swapBtn.textContent = 'Start Swap ⚡';
}

function updateProgress(percent) {
    const bar = document.getElementById('progressBar');
    const text = document.getElementById('progressText');
    bar.style.width = `${percent}%`;
    text.textContent = `${percent}%`;
}

// Mode Switching
const modeFileBtn = document.getElementById('modeFile');
const modeCameraBtn = document.getElementById('modeCamera');
const targetDropZone = document.getElementById('targetDropZone');
const cameraSection = document.getElementById('cameraSection');
const mirrorToggle = document.getElementById('mirrorToggle');

modeFileBtn.addEventListener('click', () => setMode('file'));
modeCameraBtn.addEventListener('click', () => setMode('camera'));

// Mirror Logic
function updateMirror() {
    const isMirrored = mirrorToggle.checked;
    const video = document.getElementById('webcamVideo');
    const canvas = document.getElementById('swapCanvas');

    if (isMirrored) {
        video.classList.add('mirrored');
        canvas.classList.add('mirrored');
    } else {
        video.classList.remove('mirrored');
        canvas.classList.remove('mirrored');
    }
}
mirrorToggle.addEventListener('change', updateMirror);
updateMirror(); // Init

let currentMode = 'file';
let cameraStream = null;
let cameraWs = null;
let isStreaming = false;

function setMode(mode) {
    currentMode = mode;
    if (mode === 'file') {
        modeFileBtn.classList.add('active');
        modeCameraBtn.classList.remove('active');
        targetDropZone.hidden = false;
        cameraSection.hidden = true;
        stopCamera();
        swapBtn.textContent = 'Start Swap ⚡';
        swapBtn.onclick = startFileSwap; // Rebind click
    } else {
        modeCameraBtn.classList.add('active');
        modeFileBtn.classList.remove('active');
        cameraSection.hidden = false;
        targetDropZone.hidden = true;
        startCamera();
        swapBtn.textContent = 'Start Camera Swap 🔴';
        swapBtn.onclick = toggleCameraSwap; // Rebind click
    }
}

// Camera Logic
async function startCamera() {
    try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
        const video = document.getElementById('webcamVideo');
        video.srcObject = stream;
        cameraStream = stream;
        swapBtn.disabled = !document.getElementById('sourcePreview').hidden ? false : true;

        // Wait for video to load
        video.onloadedmetadata = () => {
            // Init canvases
            const captureCanvas = document.getElementById('captureCanvas');
            captureCanvas.width = video.videoWidth;
            captureCanvas.height = video.videoHeight;
        };

    } catch (e) {
        alert("Camera access denied or unavailable.");
    }
}

function stopCamera() {
    if (cameraStream) {
        cameraStream.getTracks().forEach(track => track.stop());
        cameraStream = null;
    }
    if (cameraWs) {
        cameraWs.close();
        cameraWs = null;
    }
    isStreaming = false;
}

async function toggleCameraSwap() {
    if (isStreaming) {
        // Stop Streaming
        isStreaming = false;
        if (cameraWs) cameraWs.close();
        swapBtn.textContent = 'Start Camera Swap 🔴';
        return;
    }

    // Start Streaming
    const sourceFile = sourceInput.files[0];
    if (!sourceFile) {
        alert("Please select a Source Face first!");
        return;
    }

    swapBtn.textContent = 'Stop Swap ⏹️';
    swapBtn.disabled = true;

    // Upload Source Face first
    const formData = new FormData();
    formData.append('file', sourceFile);
    const res = await fetch(`${API_URL}/upload`, { method: 'POST', body: formData });
    const data = await res.json();
    const sourceId = data.file_id;

    swapBtn.disabled = false;
    isStreaming = true;

    // Connect WS
    cameraWs = new WebSocket(`ws://localhost:8000/ws-camera/${sourceId}`);

    cameraWs.onopen = () => {
        streamFrame();
    };

    cameraWs.onmessage = (msg) => {
        const blob = new Blob([msg.data], { type: "image/jpeg" });
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
            const ctx = document.getElementById('swapCanvas').getContext('2d');
            document.getElementById('swapCanvas').width = img.width;
            document.getElementById('swapCanvas').height = img.height;
            ctx.drawImage(img, 0, 0);
            URL.revokeObjectURL(url);

            if (isStreaming) requestAnimationFrame(streamFrame);
        };
        img.src = url;
    };

    cameraWs.onclose = () => {
        isStreaming = false;
        swapBtn.textContent = 'Start Camera Swap 🔴';
    };
}

function streamFrame() {
    if (!isStreaming || !cameraWs || cameraWs.readyState !== WebSocket.OPEN) return;

    const video = document.getElementById('webcamVideo');
    const canvas = document.getElementById('captureCanvas');
    const ctx = canvas.getContext('2d');

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob((blob) => {
        if (blob && cameraWs.readyState === WebSocket.OPEN) {
            cameraWs.send(blob);
        }
    }, 'image/jpeg', 0.8);
}

// Initial binding
function initialBind() {
    swapBtn.onclick = startFileSwap;
}

const startFileSwap = async () => {
    swapBtn.disabled = true;
    swapBtn.textContent = 'Uploading...';

    try {
        const sourceFile = sourceInput.files.length ? sourceInput.files[0] : null;
        const targetFile = targetInput.files.length ? targetInput.files[0] : null;

        if (!sourceFile || !targetFile) {
            alert("Please select files first.");
            resetBtn();
            return;
        }

        // Upload Source
        const sourceForm = new FormData();
        sourceForm.append('file', sourceFile);
        const sourceRes = await fetch(`${API_URL}/upload`, { method: 'POST', body: sourceForm });
        const sourceData = await sourceRes.json();

        // Upload Target
        const targetForm = new FormData();
        targetForm.append('file', targetFile);
        const targetRes = await fetch(`${API_URL}/upload`, { method: 'POST', body: targetForm });
        const targetData = await targetRes.json();

        swapBtn.textContent = 'Processing...';

        // Start Process
        const processUrl = `${API_URL}/process?source_id=${sourceData.file_id}&target_id=${targetData.file_id}`;
        const procRes = await fetch(processUrl, { method: 'POST' });
        const procData = await procRes.json();

        // Connect WebSocket for progress
        const ws = new WebSocket(`ws://localhost:8000/ws`);
        document.getElementById('outputSection').hidden = false;
        document.getElementById('progressContainer').hidden = false;

        ws.onmessage = (event) => {
            const msg = JSON.parse(event.data);
            if (msg.progress >= 0) {
                updateProgress(msg.progress);
                if (msg.progress === 100) {
                    showResult(msg.data); // data contains filename
                    ws.close();
                    resetBtn();
                }
            } else {
                alert("Error: " + msg.data);
                ws.close();
                resetBtn();
            }
        };

    } catch (e) {
        console.error(e);
        alert("An error occurred: " + e.message);
        resetBtn();
    }
};

// Remove old listener (trick: clear and re-bind)
const newBtn = swapBtn.cloneNode(true);
swapBtn.parentNode.replaceChild(newBtn, swapBtn);
// Update references
const freshSwapBtn = document.getElementById('swapBtn');
// But since I used 'const swapBtn' at top, I need to be careful. 
// Easier: Just don't use addEventListener for the 'click' at the top, or overwrite it.
// The code above 'swapBtn.addEventListener' at line 82 is what I want to replace.
// I'll assume 'app.js' runs once. I should replace the ENTIRE block from line 82 to 144.

initialBind(); // Bind file swap by default

// ... copy of previous swap logic ...

