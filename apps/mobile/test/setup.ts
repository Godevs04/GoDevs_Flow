/** In-memory stand-ins for phone hardware only. Network behaviour is driven by each test through `fetch`. */
const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
  getItemAsync: jest.fn(async (k: string) => mockStore.get(k) ?? null),
  setItemAsync: jest.fn(async (k: string, v: string) => void mockStore.set(k, v)),
  deleteItemAsync: jest.fn(async (k: string) => void mockStore.delete(k)),
}));
const mockFiles = new Map<string, string>();
jest.mock('expo-file-system', () => ({
  Paths: { document: '/doc', cache: '/cache' },
  File: class {
    uri: string;
    constructor(...p: string[]) { this.uri = p.join('/'); }
    get exists() { return mockFiles.has(this.uri); }
    create() { mockFiles.set(this.uri, ''); }
    async write(s: string) { await Promise.resolve(); mockFiles.set(this.uri, s); }
    writeSync(s: string) { mockFiles.set(this.uri, s); }
    async arrayBuffer() { return new Uint8Array([0xff, 0xd8, 0xff]).buffer; }
    textSync() { return mockFiles.get(this.uri)!; }
    delete() { mockFiles.delete(this.uri); }
  },
}));
jest.mock('expo-network', () => ({ getNetworkStateAsync: jest.fn(async () => ({ isConnected: true })) }));
jest.mock('expo-crypto', () => { let n = 0; return { randomUUID: () => `key-${++n}` }; });
jest.mock('expo-local-authentication', () => ({ SecurityLevel: { NONE: 0 }, getEnrolledLevelAsync: jest.fn(async () => 3), authenticateAsync: jest.fn(async () => ({ success: true })) }));
jest.mock('expo-image-picker', () => ({ requestCameraPermissionsAsync: jest.fn(async () => ({ granted: true })), launchCameraAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: 'file:///big.heic', width: 4000, height: 3000 }] })), launchImageLibraryAsync: jest.fn(async () => ({ canceled: true, assets: null })) }));
const mockResize = jest.fn();
jest.mock('expo-image-manipulator', () => ({ SaveFormat: { JPEG: 'jpeg' }, ImageManipulator: { manipulate: () => ({ resize: mockResize, renderAsync: async () => ({ saveAsync: async () => ({ uri: 'file:///small.jpg' }) }) }) } }));
(globalThis as Record<string, unknown>).__resize = mockResize;
(globalThis as Record<string, unknown>).__store = mockStore;
(globalThis as Record<string, unknown>).__files = mockFiles;
