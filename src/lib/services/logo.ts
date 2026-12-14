/** Public URL of an organization logo stored in the public "logos" bucket. */
export function logoPublicUrl(logoPath: string | null | undefined): string | null {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!logoPath || !base) return null;
  const safePath = logoPath.split("/").map(encodeURIComponent).join("/");
  return `${base.replace(/\/+$/, "")}/storage/v1/object/public/logos/${safePath}`;
}
