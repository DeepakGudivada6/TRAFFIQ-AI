# TRAFFIQ AI CV Service - Production CPU Dockerfile
# Compatible with Render, Railway, Fly.io, Coolify, or any Docker host (no Google Cloud required).
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PORT=8001 \
    CV_SERVICE_HOST=0.0.0.0 \
    CV_PRELOAD_MODEL=true \
    CV_JOB_RETENTION_SECONDS=3600 \
    CV_MAX_STORED_JOBS=12 \
    OMP_NUM_THREADS=2 \
    MKL_NUM_THREADS=2

# System libraries required by OpenCV headless, H.264 MP4 encoding, and Tesseract fallback
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    libgl1 \
    libglib2.0-0 \
    tesseract-ocr \
    tesseract-ocr-eng \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install CPU-only PyTorch first to keep image size and RAM usage reasonable
COPY requirements.txt .
RUN pip install --upgrade pip \
    && pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu \
    && pip install -r requirements.txt

# Copy service code
COPY detector.py plate_ocr.py jobs.py violations.py server.py download_models.py test_cli.py ./

# Optionally pre-download pretrained weights into the image at build time
ARG DOWNLOAD_MODELS=true
ARG VEHICLE_MODEL=yolo11n.pt
RUN if [ "$DOWNLOAD_MODELS" = "true" ]; then \
      python download_models.py --vehicle-model "$VEHICLE_MODEL"; \
    fi

# Run as non-root user
RUN useradd --create-home --shell /bin/bash traffiq \
    && mkdir -p /app/models /tmp/traffiq_cv_jobs \
    && chown -R traffiq:traffiq /app /tmp/traffiq_cv_jobs
USER traffiq

EXPOSE 8001

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD python -c "import os,urllib.request; port=os.environ.get('PORT','8001'); urllib.request.urlopen(f'http://127.0.0.1:{port}/health', timeout=4).read()" || exit 1

CMD ["sh", "-c", "exec uvicorn server:app --host 0.0.0.0 --port ${PORT:-8001} --workers 1"]
