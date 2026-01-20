import cv2
import numpy as np
import insightface
from insightface.app import FaceAnalysis
import onnxruntime
import os
import threading

# Configuration for Low-End PC / RTX 3050 4GB
PROVIDERS = [
    ('CUDAExecutionProvider', {
        'device_id': 0,
        'arena_extend_strategy': 'kNextPowerOfTwo',
        'gpu_mem_limit': 4 * 1024 * 1024 * 1024, # 4GB Limit
        'cudnn_conv_algo_search': 'EXHAUSTIVE',
        'do_copy_in_default_stream': True,
    }),
    'CPUExecutionProvider',
]

class OptiSwapper:
    def __init__(self, model_dir='../models'):
        self.model_dir = model_dir
        
        # Heavy App: For Source Image Analysis (Needs Recognition/Embedding)
        self.app_full = FaceAnalysis(name='buffalo_l', providers=PROVIDERS, allowed_modules=['detection', 'recognition'])
        self.app_full.prepare(ctx_id=0, det_size=(640, 640))
        
        # Light App: For Real-time Stream Target Analysis (Needs only Detection/Landmarks)
        self.app_det = FaceAnalysis(name='buffalo_l', providers=PROVIDERS, allowed_modules=['detection'])
        self.app_det.prepare(ctx_id=0, det_size=(640, 640))
        
        self.swapper = None
        self.load_swapper()

    def load_swapper(self):
        # Placeholder for loading the inswapper_128.onnx
        # In a real scenario, this would load the specific ONNX file
        model_path = os.path.join(self.model_dir, 'inswapper_128.onnx')
        if os.path.exists(model_path):
             self.swapper = insightface.model_zoo.get_model(model_path, providers=PROVIDERS)
        else:
            print(f"Warning: Swap model not found at {model_path}")

    def get_face(self, img_data, extract_embedding=True):
        # Use appropriate model based on need
        app = self.app_full if extract_embedding else self.app_det
        faces = app.get(img_data)
        return sorted(faces, key=lambda x: x.bbox[0]) if faces else []

    def process_frame(self, source_face, target_img):
        if not self.swapper:
            return target_img
        
        try:
            # Optimize: Target only needs detection, not embedding
            target_faces = self.get_face(target_img, extract_embedding=False)
            res = target_img.copy()

            for i, face in enumerate(target_faces):
                # Visualize Detection (Green Box)
                box = face.bbox.astype(int)
                cv2.rectangle(res, (box[0], box[1]), (box[2], box[3]), (0, 255, 0), 2)

                try:
                    res = self.swapper.get(res, face, source_face, paste_back=True)
                except Exception as swap_err:
                    print(f"DEBUG: swapper.get failed for face {i}: {swap_err}")
                    # Visualize Failure (Red Box)
                    cv2.rectangle(res, (box[0], box[1]), (box[2], box[3]), (0, 0, 255), 2)
                    pass # Continue to next face

            return res
        except Exception as e:
            print(f"DEBUG: process_frame outer error: {e}")
            return target_img

    def process_image(self, source_face, img_bytes):
        # Convert bytes to numpy array
        try:
            nparr = np.frombuffer(img_bytes, np.uint8)
            img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
            
            if img is None:
                print("DEBUG: imdecode returned None")
                return None
            
            # print(f"DEBUG: Processing frame shape {img.shape}")
            result = self.process_frame(source_face, img)
            
            if result is None:
                print("DEBUG: process_frame returned None")
                return None

            # Encode back to jpg
            _, buffer = cv2.imencode('.jpg', result)
            return buffer.tobytes()
        except Exception as e:
            print(f"DEBUG: process_image Exception: {e}")
            return None

    def process_video(self, source_img_path, target_video_path, output_path, progress_callback=None):
        # Read source image - NEEDS EMBEDDING
        source_img = cv2.imread(source_img_path)
        source_faces = self.get_face(source_img, extract_embedding=True)
        if not source_faces:
            raise Exception("No face found in source image")
        source_face = source_faces[0]

        cap = cv2.VideoCapture(target_video_path)
        fps = cap.get(cv2.CAP_PROP_FPS)
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        
        # Setup Video Writer
        fourcc = cv2.VideoWriter_fourcc(*'mp4v')
        out = cv2.VideoWriter(output_path, fourcc, fps, (int(cap.get(3)), int(cap.get(4))))

        frame_count = 0
        while cap.isOpened():
            ret, frame = cap.read()
            if not ret:
                break
            
            # Optimization: Resize if too large? For now, keep original to maintain quality.
            # Processing
            try:
                result_frame = self.process_frame(source_face, frame)
                out.write(result_frame)
            except Exception as e:
                print(f"Frame processing error: {e}")
                out.write(frame) # Write original on error

            frame_count += 1
            if progress_callback:
                progress_callback(int((frame_count / total_frames) * 100))

        cap.release()
        out.release()
        return output_path

# Global instance
engine = OptiSwapper()
