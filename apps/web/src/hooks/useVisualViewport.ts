import { useEffect } from 'react';

// Some mobile browsers resize only the visual viewport when the keyboard opens.
// Leave pinch zoom and browsers that already resize the layout viewport alone.
export function useVisualViewport() {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    function reset() {
      root.removeAttribute('data-keyboard-open');
      root.style.removeProperty('--nt-visible-height');
      root.style.removeProperty('--nt-visible-top');
    }
    const sync = () => {
      if (viewport.scale !== 1 || window.innerHeight - viewport.height < 100) {
        reset();
        return;
      }
      root.dataset.keyboardOpen = 'true';
      root.style.setProperty('--nt-visible-height', viewport.height + 'px');
      root.style.setProperty('--nt-visible-top', viewport.offsetTop + 'px');
    };
    sync();
    viewport.addEventListener('resize', sync);
    viewport.addEventListener('scroll', sync);
    return () => {
      viewport.removeEventListener('resize', sync);
      viewport.removeEventListener('scroll', sync);
      reset();
    };
  }, []);
}
