/**
 * Feature flags for UNION HUST.
 * Shared Spaces is temporarily disabled in the UI per Đợt 8 scope while
 * keeping its components and data models intact for future restoration.
 *
 * B1-FINAL: Demo A ↔ B chỉ bật trong môi trường phát triển (Vite dev server – `bun run dev`) để kiểm thử.
 * Bản build production (`bun run build`, chạy cục bộ hoặc trên Vercel) ẩn và vô hiệu hóa Demo.
 * Mã nguồn và dữ liệu Demo được giữ nguyên.
 */
export function resolveDemoModeEnabled(
  env: { DEV?: boolean } | undefined
): boolean {
  return env?.DEV === true;
}

export const FEATURE_FLAGS = {
  SHARED_SPACES_ENABLED: false,
  DEMO_MODE_ENABLED: resolveDemoModeEnabled(import.meta.env),
} as const;
