/** Entra ou sai de tela cheia. No iPhone só o <video> aceita. */
export function alternarTelaCheia(el: HTMLElement | null) {
  if (document.fullscreenElement) {
    void document.exitFullscreen();
    return;
  }
  if (!el) return;
  if (el.requestFullscreen) {
    void el.requestFullscreen().catch(() => undefined);
    return;
  }
  const video = el.querySelector('video') as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
  video?.webkitEnterFullscreen?.();
}
