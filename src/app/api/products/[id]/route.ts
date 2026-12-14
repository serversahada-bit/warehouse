import { fail, handle, ok, requireUser } from '@/lib/auth';
import { getProduct, updateProduct } from '@/lib/pos';
import { ROLES } from '@/lib/access';
import { parseProductForm } from '../_form';

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  await requireUser(ROLES.STOCK);
  const id = Number((await ctx.params).id);
  const current = await getProduct(id);
  if (!current) return fail('Produk tidak ditemukan di POS.', 404);
  const input = await parseProductForm(req, current.image_url);
  await updateProduct(id, input);
  return ok(await getProduct(id), 'Produk berhasil diperbarui.');
});
