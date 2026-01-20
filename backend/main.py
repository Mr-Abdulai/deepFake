from fastapi import FastAPI, WebSocket
from fastapi.middleware.cors import CORSMiddleware
import uvicorn
import os

app = FastAPI(title="OptiSwap API", version="1.0.0")

# Enable CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/")
async def root():
    return {"status": "online", "message": "OptiSwap Backend Running"}

@app.get("/system-info")
async def system_info():
    import onnxruntime as ort
    providers = ort.get_available_providers()
    return {
        "device": "CUDA" if "CUDAExecutionProvider" in providers else "CPU",
        "providers": providers
    }

from routes import router
app.include_router(router)

if __name__ == "__main__":
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
