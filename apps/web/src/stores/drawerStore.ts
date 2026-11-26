import { useEffect, useState } from 'react';

export type RightDrawerTab = 'comments' | 'versions' | 'audit' | 'attachments' | null;

class DrawerStore {
  private activeDrawer: RightDrawerTab = null;
  private listeners = new Set<() => void>();

  public getActiveDrawer(): RightDrawerTab {
    return this.activeDrawer;
  }

  public setActiveDrawer(tab: RightDrawerTab): void {
    this.activeDrawer = tab;
    this.listeners.forEach((fn) => fn());
  }

  public toggleDrawer(tab: Exclude<RightDrawerTab, null>): void {
    this.setActiveDrawer(this.activeDrawer === tab ? null : tab);
  }

  public close(): void {
    if (this.activeDrawer !== null) {
      this.setActiveDrawer(null);
    }
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

export const drawerStore = new DrawerStore();

export function useDrawerStore() {
  const [activeDrawer, setActive] = useState<RightDrawerTab>(() => drawerStore.getActiveDrawer());

  useEffect(() => {
    setActive(drawerStore.getActiveDrawer());
    return drawerStore.subscribe(() => setActive(drawerStore.getActiveDrawer()));
  }, []);

  return {
    activeDrawer,
    setActiveDrawer: (tab: RightDrawerTab) => drawerStore.setActiveDrawer(tab),
    toggleDrawer: (tab: Exclude<RightDrawerTab, null>) => drawerStore.toggleDrawer(tab),
    closeDrawer: () => drawerStore.close(),
  };
}
