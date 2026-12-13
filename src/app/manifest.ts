import type { MetadataRoute } from "next";

/** M12 PWA manifest. Installing adds a shortcut; nothing is cached offline. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "家庭车库",
    short_name: "家庭车库",
    description: "家庭内部私密车辆管理",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#f7f7f5",
    theme_color: "#1c1c1a",
    lang: "zh-CN",
    icons: [
      { src: "/icon", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/apple-icon", sizes: "180x180", type: "image/png" },
    ],
    shortcuts: [
      { name: "家庭总览", url: "/dashboard" },
      { name: "通知", url: "/dashboard/notifications" },
    ],
  };
}
