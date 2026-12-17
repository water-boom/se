import { useRef, useSyncExternalStore } from 'react';
import { kbStore, KnowledgeBaseStore } from '../knowledgeBaseStore';

const subscribeToKb = (listener: () => void) => kbStore.subscribe(listener);

export function shallowEqual<T>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) {
    return false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!Object.is(a[i], b[i])) return false;
    }
    return true;
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (
      !Object.prototype.hasOwnProperty.call(b, key) ||
      !Object.is((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])
    ) {
      return false;
    }
  }
  return true;
}

/**
 * 基于 React 18 useSyncExternalStore 的细粒度知识库订阅 Hook。
 * 通过 store version + selector 引用缓存快照，避免无关状态变更导致的多余重渲染。
 */
export function useKbSelector<T>(
  selector: (store: KnowledgeBaseStore) => T,
  isEqual: (a: T, b: T) => boolean = Object.is,
): T {
  const selectorRef = useRef(selector);
  const isEqualRef = useRef(isEqual);
  selectorRef.current = selector;
  isEqualRef.current = isEqual;

  const cacheRef = useRef<{
    version: number;
    selector: (store: KnowledgeBaseStore) => T;
    value: T;
  } | null>(null);

  const getSnapshot = () => {
    const version = kbStore.getVersion();
    const currentSelector = selectorRef.current;
    const cached = cacheRef.current;
    if (cached && cached.version === version && cached.selector === currentSelector) {
      return cached.value;
    }
    const next = currentSelector(kbStore);
    if (cached && isEqualRef.current(cached.value, next)) {
      cached.version = version;
      cached.selector = currentSelector;
      return cached.value;
    }
    cacheRef.current = { version, selector: currentSelector, value: next };
    return next;
  };

  return useSyncExternalStore(subscribeToKb, getSnapshot, getSnapshot);
}
