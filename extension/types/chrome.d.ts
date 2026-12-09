declare namespace chrome {
  namespace runtime {
    interface LastError {
      message?: string;
    }

    interface MessageSender {
      tab?: chrome.tabs.Tab;
      id?: string;
      url?: string;
      frameId?: number;
    }

    const lastError: LastError | undefined;
    const id: string;

    const onMessage: {
      addListener(
        callback: (
          message: any,
          sender: MessageSender,
          sendResponse: (response?: any) => void
        ) => boolean | void
      ): void;
      removeListener(
        callback: (
          message: any,
          sender: MessageSender,
          sendResponse: (response?: any) => void
        ) => boolean | void
      ): void;
    };

    function sendMessage<T = any>(
      message: any,
      callback?: (response: T) => void
    ): void;

    function getURL(path: string): string;
  }

  namespace storage {
    interface StorageArea {
      get(
        keys?: string | string[] | Record<string, any> | null
      ): Promise<Record<string, any>>;
      get(
        keys: string | string[] | Record<string, any> | null,
        callback: (items: Record<string, any>) => void
      ): void;
      set(items: Record<string, any>): Promise<void>;
      set(items: Record<string, any>, callback: () => void): void;
      remove(keys: string | string[]): Promise<void>;
      remove(keys: string | string[], callback: () => void): void;
      clear(callback?: () => void): void;
    }

    const local: StorageArea;
    const sync: StorageArea;
  }

  namespace tabs {
    interface Tab {
      id?: number;
      url?: string;
      pendingUrl?: string;
      title?: string;
      active: boolean;
      windowId: number;
      status?: string;
      index: number;
    }

    interface QueryInfo {
      active?: boolean;
      currentWindow?: boolean;
      url?: string | string[];
      lastFocusedWindow?: boolean;
    }

    function query(queryInfo: QueryInfo): Promise<Tab[]>;
    function query(
      queryInfo: QueryInfo,
      callback: (result: Tab[]) => void
    ): void;

    function sendMessage<T = any>(
      tabId: number,
      message: any
    ): Promise<T>;
    function sendMessage<T = any>(
      tabId: number,
      message: any,
      callback: (response: T) => void
    ): void;

    function create(createProperties: {
      url?: string;
      active?: boolean;
    }): Promise<Tab>;
    function create(
      createProperties: { url?: string; active?: boolean },
      callback?: (tab: Tab) => void
    ): void;

    function reload(tabId?: number): Promise<void>;
  }
}
