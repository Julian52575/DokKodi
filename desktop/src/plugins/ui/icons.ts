import {
  Bell, Calendar, Check, Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSnow, CloudSun,
  Clock, Droplets, Film, Heart, Info, Moon, Music, Pause, Play, RefreshCw, Settings, Star, Sun, Thermometer,
  Timer, Tv, TriangleAlert, Volume2, Wifi, WifiOff, Wind, X, type LucideIcon,
} from "lucide-react";
import type { IconName } from "./nodes";

export const ICONS: Record<IconName, LucideIcon> = {
  sun: Sun, "cloud-sun": CloudSun, cloud: Cloud, "cloud-rain": CloudRain, "cloud-drizzle": CloudDrizzle,
  "cloud-snow": CloudSnow, "cloud-lightning": CloudLightning, "cloud-fog": CloudFog, moon: Moon, wind: Wind,
  thermometer: Thermometer, droplets: Droplets, clock: Clock, timer: Timer, calendar: Calendar, music: Music,
  film: Film, tv: Tv, play: Play, pause: Pause, star: Star, heart: Heart, bell: Bell, wifi: Wifi,
  "wifi-off": WifiOff, volume: Volume2, info: Info, warning: TriangleAlert, check: Check, x: X,
  refresh: RefreshCw, settings: Settings,
};
