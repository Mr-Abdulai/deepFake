from fastapi import APIRouter, UploadFile, File, HTTPException, WebSocket
from fastapi.responses import FileResponse
import shutil
import os
import uuid
from core import engine
import asyncio
import cv2

router = APIRouter()

UPLOAD_DIR = "uploads"
OUTPUT_DIR = "outputs"
os.makedirs(UPLOAD_DIR, exist_ok=True)
os.makedirs(OUTPUT_DIR, exist_ok=True)

active_websockets = set()

@router.post("/upload")
async def upload_file(source: UploadFile = File(None), target: UploadFile = File(None)):
    response = {}
    
    if source:
        file_id = str(uuid.uuid4())
        ext = source.filename.split('.')[-1]
        file_path = os.path.join(UPLOAD_DIR, f"{file_id}.{ext}")
        with open(file_path, "wb") as buffer:
            shutil.copyfileobj(source.file, buffer)
        response["source_id"] = file_id
        
    if target:
        file_id = str(uuid.uuid4())
        ext = target.filename.split('.')[-1]
        file_path = os.path.join(UPLOAD_DIR, f"{file_id}.{ext}")
        with open(file_path, "wb") as buffer:
            shutil.copyfileobj(target.file, buffer)
        response["target_id"] = file_id

    if not response:
         raise HTTPException(status_code=422, detail="Expected 'source' or 'target' file fields")

    return response

@router.post("/process")
async def process_swap(source_id: str, target_id: str):
    # Find files (simplified lookup for demo)
    # in real app, store metadata in DB
    source_path = None
    target_path = None

    for f in os.listdir(UPLOAD_DIR):
        if f.startswith(source_id):
            source_path = os.path.join(UPLOAD_DIR, f)
        if f.startswith(target_id):
            target_path = os.path.join(UPLOAD_DIR, f)
    
    if not source_path or not target_path:
        raise HTTPException(status_code=404, detail="Files not found")

    output_filename = f"out_{target_id}.mp4"
    output_path = os.path.join(OUTPUT_DIR, output_filename)

    # Background task wrapper
    async def run_processing():
        def progress_cb(percent):
            # Broadcast progress (simplified)
            # In production, use specific connection ID
             asyncio.create_task(broadcast_progress(percent))

        try:
             # Run synchronous CV2 code in thread pool
            loop = asyncio.get_event_loop()
            await loop.run_in_executor(None, engine.process_video, source_path, target_path, output_path, progress_cb)
            await broadcast_progress(100, output_filename)
        except Exception as e:
            print(f"Error: {e}")
            await broadcast_progress(-1, str(e))

    asyncio.create_task(run_processing())
    return {"status": "processing_started", "output_id": target_id}

@router.get("/result/{filename}")
async def get_result(filename: str):
    path = os.path.join(OUTPUT_DIR, filename)
    if os.path.exists(path):
        return FileResponse(path)
    raise HTTPException(status_code=404)

async def broadcast_progress(percent, data=None):
    for ws in active_websockets:
        try:
            await ws.send_json({"progress": percent, "data": data})
        except:
            pass

@router.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    active_websockets.add(websocket)
    try:
        while True:
            await websocket.receive_text()
    except:
        active_websockets.remove(websocket)

@router.websocket("/ws-camera/{source_id}")
async def camera_websocket(websocket: WebSocket, source_id: str):
    await websocket.accept()
    
    # Load source face
    source_path = None
    for f in os.listdir(UPLOAD_DIR):
        if f.startswith(source_id):
            source_path = os.path.join(UPLOAD_DIR, f)
            break
            
    if not source_path:
        await websocket.close(code=4004, reason="Source not found")
        return

    # Pre-calculate source face to save time per frame
    # In a real async app we might want to do this off the event loop or cache it
    try:
        source_img = cv2.imread(source_path)
        source_faces = engine.get_face(source_img)
        if not source_faces:
            await websocket.close(code=4000, reason="No face in source")
            return
        source_face = source_faces[0]
    except Exception as e:
        print(f"Error loading source: {e}")
        await websocket.close(code=4000, reason="Error loading source")
        return

    try:
        print(f"WS: Camera connected for source {source_id}")
        frame_count = 0
        while True:
            data = await websocket.receive_bytes()
            frame_count += 1
            if frame_count <= 10 or frame_count % 30 == 0:
                print(f"WS: Received frame {frame_count}, size={len(data)}")
            
            # Run processing in thread pool to avoid blocking async loop
            loop = asyncio.get_event_loop()
            result_bytes = await loop.run_in_executor(None, engine.process_image, source_face, data)
            
            if result_bytes:
                await websocket.send_bytes(result_bytes)
            else:
                print("WS: process_image returned None")
                
    except Exception as e:
        print(f"WS Error: {e}")
    finally:
        pass
