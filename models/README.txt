IMPORTANT: Model Weights Required

To run this application, you need to download specific AI model weights and place them in this 'models' directory.

1. **inswapper_128.onnx**
   - This is the core face swap model.
   - You can find it on Hugging Face or via a Google Search.
   - Filename must be exactly: `inswapper_128.onnx`
   - Place it directly in `models/inswapper_128.onnx`

2. **buffalo_l** (InsightFace detection models)
   - These are usually downloaded automatically by the `insightface` library to `~/.insightface/models/buffalo_l`.
   - If auto-download fails, manually download the `buffalo_l` zip, extract it, and place the files here so the path looks like `models/buffalo_l/1k3d68.onnx`, etc.
   - *Note: The current code relies on automatic download by InsightFace, but manual placement is a good fallback.*

Once downloaded, your `models` directory should look like:
/models
  ├── inswapper_128.onnx
  └── ... (other files if manual)
