import {
  Component,
  type ComponentType,
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from 'react';
import { actExtension, useRawSlice, useSlice } from './live.ts';
import { Empty } from './ui.tsx';

/** What an extension's web.tsx may export. */
export interface ExtensionModule {
  Guest?: ComponentType;
  Screen?: ComponentType;
  Admin?: ComponentType;
}

const cache = new Map<string, Promise<ExtensionModule>>();

function load(id: string, bundle: string): Promise<ExtensionModule> {
  const key = `${id}@${bundle}`;
  let module = cache.get(key);
  if (!module) {
    if (!document.getElementById(`ext-css-${key}`)) {
      const css = document.createElement('link');
      css.id = `ext-css-${key}`;
      css.rel = 'stylesheet';
      css.href = `/ext/${id}/web.css?v=${bundle}`;
      document.head.append(css);
    }
    module = import(/* @vite-ignore */ `/ext/${id}/web.js?v=${bundle}`) as Promise<ExtensionModule>;
    module.catch(() => cache.delete(key));
    cache.set(key, module);
  }
  return module;
}

const ExtensionId = createContext('');

/** State and actions of the extension the calling component belongs to. */
export function useExtension<Public, Personal = null, Admin = null>() {
  const id = useContext(ExtensionId);
  const info = useSlice('extensions').find((x) => x.id === id);
  return {
    id,
    state: useRawSlice<Public>(`ext:${id}`),
    mine: useRawSlice<Personal>(`ext:${id}:me`),
    admin: useRawSlice<Admin>(`ext:${id}:admin`),
    settings: info?.values ?? {},
    act: <T = unknown>(name: string, input?: unknown) => actExtension<T>(id, name, input),
  };
}

class Boundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: unknown) {
    console.error('Extension crashed:', e);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** Shows one page of an extension. If it crashes, only this area is affected. */
export function ExtensionView({
  id,
  part,
  fallback = <Empty>Diese Seite ist gerade nicht verfügbar.</Empty>,
}: {
  id: string;
  part: keyof ExtensionModule;
  fallback?: ReactNode;
}) {
  const info = useSlice('extensions').find((x) => x.id === id);
  const [module, setModule] = useState<ExtensionModule | null>(null);
  const [failed, setFailed] = useState(false);
  const bundle = info?.enabled ? info.bundle : null;
  useEffect(() => {
    setFailed(false);
    if (!bundle) {
      setModule(null);
      return;
    }
    let current = true;
    load(id, bundle).then(
      (m) => current && setModule(m),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [id, bundle]);
  if (!info?.enabled || failed) return fallback;
  const View = module?.[part];
  if (!module) return null;
  if (!View) return fallback;
  return (
    <ExtensionId.Provider value={id}>
      <Boundary key={`${id}${bundle}`} fallback={fallback}>
        <View />
      </Boundary>
    </ExtensionId.Provider>
  );
}
