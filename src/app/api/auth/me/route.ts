import { handle, ok, requireUser } from '@/lib/auth';

// Role & izin terbaru, supaya menu ikut berubah tanpa login ulang setelah Super Admin mengubah izin.
export const GET = handle(async () => ok(await requireUser()));
