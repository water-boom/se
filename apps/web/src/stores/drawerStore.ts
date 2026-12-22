import { useEffect, useState } from 'react';

export type InspectorTab = 'outline' | 'comments' | 'history' | 'info';
export type RightDrawerTab = InspectorTab | 'versions' | 'attachments' | null;

export function getInspectorTab(tab: RightDrawerTab): InspectorTab | null {
  if (tab === 'outline' || tab === 'comments' || tab === 'history' || tab === 'info') return tab;
  return null;
}

export interface VersionDrawerFocus {
  versionId?: string | null;
  showDiff?: boolean;
  create?: boolean;
}

class DrawerStore {
  private activeDrawer: RightDrawerTab = null;
  private versionFocus: VersionDrawerFocus = {};
  private listeners = new Set<() => void>();

  public getActiveDrawer(): RightDrawerTab {
    return this.activeDrawer;
  }

  public getVersionFocus(): VersionDrawerFocus {
    return this.versionFocus;
  }

  public setActiveDrawer(tab: RightDrawerTab, focus?: VersionDrawerFocus): void {
    this.activeDrawer = tab;
    this.versionFocus = focus || {};
    this.listeners.forEach((fn) => fn());
  }

  public toggleDrawer(tab: Exclude<RightDrawerTab, null>): void {
    this.setActiveDrawer(this.activeDrawer === tab ? null : tab);
  }

  public close(): void {
    if (this.activeDrawer !== null) {
      this.activeDrawer = null;
      this.versionFocus = {};
      this.listeners.forEach((fn) => fn());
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
  const [versionFocus, setVersionFocus] = useState<VersionDrawerFocus>(() =>
    drawerStore.getVersionFocus(),
  );

  useEffect(() => {
    setActive(drawerStore.getActiveDrawer());
    setVersionFocus(drawerStore.getVersionFocus());
    return drawerStore.subscribe(() => {
      setActive(drawerStore.getActiveDrawer());
      setVersionFocus(drawerStore.getVersionFocus());
    });
  }, []);

  return {
    activeDrawer,
    versionFocus,
    setActiveDrawer: (tab: RightDrawerTab, focus?: VersionDrawerFocus) =>
      drawerStore.setActiveDrawer(tab, focus),
    toggleDrawer: (tab: Exclude<RightDrawerTab, null>) => drawerStore.toggleDrawer(tab),
    closeDrawer: () => drawerStore.close(),
  };
}
