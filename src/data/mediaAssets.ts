import type { CameraFeed } from '../types/traffic';

export const MEDIA_ASSETS: Record<CameraFeed['imageKey'], string> = {
  benz_circle: '/src/assets/images/cam_benz_circle_vijayawada_1797925404117.jpg',
  beach_road: '/src/assets/images/cam_beach_road_vizag_1797925405610.jpg',
  mg_road: '/src/assets/images/cam_mg_road_vijayawada_1797925405613.jpg',
  alipiri: '/src/assets/images/cam_alipiri_tirupati_1797925404134.jpg',
  city_aerial: '/src/assets/images/intro_fallback_city_1797925405765.jpg',
  daylight_amaravati: '/src/assets/images/cam_daylight_amaravati_1797928446523.jpg',
};

export const INTRO_FALLBACK_IMAGE = '/src/assets/images/intro_daylight_drone_fallback_1797928446578.jpg';
export const INTRO_VIDEO_PATH = '/videos/city-traffic-intro.mp4';
