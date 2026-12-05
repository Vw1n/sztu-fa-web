import { useCallback, useEffect, useRef } from 'react';
import type { Location } from 'react-router-dom';

const scrollKeys = new Set(['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' ']);
const matchHighlightAttribute = 'data-schedule-return-highlight';
const matchHighlightDurationMs = 2_500;

export function useHomeAnchorAlignment({ pathname, hash, key, search }: Location) {
  const stopAnchorAlignment = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (pathname !== '/' || !hash) return;

    const section = document.getElementById(hash.slice(1));
    if (!section) return;

    const header = document.querySelector('header.header');
    const matchId = hash === '#matches' ? new URLSearchParams(search).get('matchId') : null;
    const dock = matchId ? document.querySelector('.mobileDock') : null;
    let matchCard: HTMLElement | null = null;
    let highlightStarted = false;
    let highlightTimeout: number | undefined;
    let animationFrame = 0;
    const userInput = new AbortController();

    const highlightMatch = (card: HTMLElement, visibleCenter: number) => {
      if (highlightStarted) return;
      const rect = card.getBoundingClientRect();
      const centered = Math.abs(rect.top + rect.height / 2 - visibleCenter) < 8;
      if (!centered || Number(window.getComputedStyle(card).opacity) < 0.98) return;

      highlightStarted = true;
      card.setAttribute(matchHighlightAttribute, '');
      highlightTimeout = window.setTimeout(() => {
        card.removeAttribute(matchHighlightAttribute);
      }, matchHighlightDurationMs);
    };

    const scheduleAlignment = () => {
      if (userInput.signal.aborted || animationFrame) return;
      animationFrame = window.requestAnimationFrame(() => {
        animationFrame = 0;
        if (matchCard && !section.contains(matchCard)) {
          stop();
          return;
        }
        if (matchId && !matchCard) {
          matchCard = section.querySelector<HTMLElement>(`[data-schedule-match-id="${CSS.escape(matchId)}"]`);
          if (matchCard) {
            resizeObserver?.observe(matchCard);
            matchCard.addEventListener('transitionend', (event) => {
              if (event.target === matchCard && event.propertyName === 'transform') scheduleAlignment();
            }, { signal: userInput.signal });
            for (let sibling = matchCard.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
              resizeObserver?.observe(sibling);
            }
          }
        }

        const headerHeight = header?.getBoundingClientRect().height ?? 72;
        const rect = (matchCard ?? section).getBoundingClientRect();
        let targetTop = rect.top - headerHeight - 4;
        let visibleCenter = 0;
        if (matchCard) {
          const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
          const dockHeight = dock?.getBoundingClientRect().height ?? 0;
          visibleCenter = (headerHeight + viewportHeight - dockHeight) / 2;
          targetTop = rect.top + rect.height / 2 - visibleCenter;
        }
        const top = Math.max(0, window.scrollY + targetTop);
        if (Math.abs(window.scrollY - top) >= 1) {
          window.scrollTo({ top, behavior: 'instant' });
        }
        if (matchCard) highlightMatch(matchCard, visibleCenter);
      });
    };

    // 赛程上方的区块可能在首轮滚动结束很久后才加载完。
    const resizeObserver = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(scheduleAlignment);
    for (let sibling = section.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
      resizeObserver?.observe(sibling);
    }
    if (section.parentElement) resizeObserver?.observe(section.parentElement);
    if (header) resizeObserver?.observe(header);
    const matchObserver = matchId ? new MutationObserver(scheduleAlignment) : null;
    matchObserver?.observe(section, { childList: true, subtree: true });

    const stop = () => {
      userInput.abort();
      resizeObserver?.disconnect();
      matchObserver?.disconnect();
      window.cancelAnimationFrame(animationFrame);
      stopAnchorAlignment.current = null;
    };
    stopAnchorAlignment.current = stop;
    const listenerOptions = { signal: userInput.signal, passive: true };
    window.addEventListener('wheel', stop, listenerOptions);
    window.addEventListener('touchmove', stop, listenerOptions);
    if (matchId) {
      section.addEventListener('change', stop, listenerOptions);
      section.addEventListener('click', (event) => {
        if (event.target instanceof Element &&
          event.target.closest('.pagination, .matchesTabs, [data-schedule-match-id]')) stop();
      }, listenerOptions);
      window.visualViewport?.addEventListener('resize', scheduleAlignment, listenerOptions);
    }
    window.addEventListener('keydown', (event) => {
      const target = event.target;
      if (event.defaultPrevented || !scrollKeys.has(event.key)) return;
      if (target instanceof HTMLElement) {
        if (target.isContentEditable || target.closest('input, textarea, select')) return;
        if (event.key === ' ' && target.closest('button, [role="button"], [role="tab"]')) return;
      }
      stop();
    }, listenerOptions);

    scheduleAlignment();
    return () => {
      stop();
      window.clearTimeout(highlightTimeout);
      matchCard?.removeAttribute(matchHighlightAttribute);
    };
  }, [pathname, hash, key, search]);

  return useCallback(() => stopAnchorAlignment.current?.(), []);
}
