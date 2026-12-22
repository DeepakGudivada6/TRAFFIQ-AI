# Local Intro Video Asset

Place a royalty-free, muted aerial Indian smart-city traffic video at:

```text
public/videos/city-traffic-intro.mp4
```

Recommended specifications:
- Format: MP4 (H.264 video codec, faststart web optimization)
- Resolution: 1920 × 1080 (16:9) or 1280 × 720
- Duration: 8–12 seconds (seamless drone approach over highway/intersection)
- Audio: Muted / stripped

When this file is present, `CinematicIntro.tsx` automatically plays it with `autoPlay`, `muted`, `loop`, `playsInline`, and `object-fit: cover`. While absent, the app displays a clean, static daylight aerial fallback frame without artificial pan/zoom or vehicle-detection overlays. Live computer-vision tracking is not yet implemented in the introduction.

# Local Computer Vision Test Mode (Sample Traffic Videos)

Any `.mp4` traffic clip placed in this directory (for example `sample_intersection.mp4`) automatically appears under **AI Vehicle Detection → Local Video Analysis → Sample Traffic Videos (Test Mode)** once the local Python CV service (`cv_service/server.py`) is running. See `cv_service/README.md` for OpenCV, PyTorch CUDA / CPU, and official YOLO weight download instructions.
