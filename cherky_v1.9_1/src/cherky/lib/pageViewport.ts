import { useLayoutEffect, useRef, useState } from "react";
import { keyboardInset } from "./keyboard";

interface ViewportSize {
  width: number;
  height: number;
}

// Keep chrome in the visual viewport, independently of the textarea's scroll.
export function usePageViewport(onResize: () => void): ViewportSize {
  const resizeRef = useRef(onResize);
  resizeRef.current = onResize;
  const [size, setSize] = useState<ViewportSize>(() => ({ width: window.innerWidth, height: window.innerHeight }));

  useLayoutEffect(() => {
    const style = document.documentElement.style;
    let lastWidth = -1;
    let lastHeight = -1;
    let frame = 0;
    let until = 0;

    const pin = () => {
      const vv = window.visualViewport;
      const unzoomed = !vv || vv.scale <= 1.05;
      const top = unzoomed && vv ? Math.max(0, vv.offsetTop) : 0;
      const bottom = window.innerHeight - keyboardInset(window.innerHeight);
      const height = Math.max(1, Math.min(unzoomed && vv ? vv.height : window.innerHeight, bottom - top));
      const width = window.innerWidth;
      style.setProperty("--vv-top", `${top}px`);
      style.setProperty("--page-vh", `${height}px`);

      if (width !== lastWidth || height !== lastHeight) {
        lastWidth = width;
        lastHeight = height;
        setSize({ width, height });
        resizeRef.current();
      }
    };

    // iOS can pan over several frames while its keyboard is opening.
    const follow = () => {
      until = performance.now() + 900;
      if (frame) return;
      const tick = () => {
        pin();
        frame = performance.now() < until ? requestAnimationFrame(tick) : 0;
      };
      frame = requestAnimationFrame(tick);
    };

    const vv = window.visualViewport;
    const vk = (navigator as Navigator & { virtualKeyboard?: EventTarget }).virtualKeyboard;
    vv?.addEventListener("resize", pin);
    vv?.addEventListener("scroll", pin);
    vk?.addEventListener("geometrychange", pin);
    window.addEventListener("resize", pin);
    document.addEventListener("focusin", follow);
    document.addEventListener("focusout", follow);
    pin();

    return () => {
      cancelAnimationFrame(frame);
      vv?.removeEventListener("resize", pin);
      vv?.removeEventListener("scroll", pin);
      vk?.removeEventListener("geometrychange", pin);
      window.removeEventListener("resize", pin);
      document.removeEventListener("focusin", follow);
      document.removeEventListener("focusout", follow);
      style.removeProperty("--vv-top");
      style.removeProperty("--page-vh");
    };
  }, []);

  return size;
}