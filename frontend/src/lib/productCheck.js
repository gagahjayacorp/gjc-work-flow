import api from "@/lib/api";

// Bandingkan produk aktif terbaru di server dengan yang sudah dimuat di form.
export async function findUnloadedProducts(loadedIds) {
  const r = await api.get("/products");
  const have = new Set(loadedIds);
  return r.data.filter((p) => !have.has(p.id));
}

export function scrollToInput(testId) {
  setTimeout(() => {
    const el = document.querySelector(`[data-testid="${testId}"]`);
    if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.focus({ preventScroll: true }); }
  }, 80);
}
