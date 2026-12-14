import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["exceljs"],
  // Mode dev (`npm run dev`) memblokir aset dev kalau dibuka dari alamat selain localhost,
  // sehingga login dari laptop lain di Wi-Fi tidak jalan. Izinkan alamat LAN & Tailscale.
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "100.*.*.*"],
};

export default nextConfig;
