/** Sample sticky notes for the landing board when no onchain notes are available. */
export interface DemoStickyNote {
  id: string;
  content: string;
  x: number;
  y: number;
  author: string;
  color: string;
  timestamp: number;
}

export const DEMO_NOTES: DemoStickyNote[] = [
  {
    id: 'demo-1',
    content: 'gm — leave a note that lives onchain forever',
    x: 120,
    y: 140,
    author: '0xDemo000000000000000000000000000000000001',
    color: 'yellow',
    timestamp: 1710000000,
  },
  {
    id: 'demo-2',
    content: 'StickyChain is a shared whiteboard.\nConnect to add yours.',
    x: 420,
    y: 100,
    author: '0xDemo000000000000000000000000000000000002',
    color: 'pink',
    timestamp: 1710003600,
  },
  {
    id: 'demo-3',
    content: 'Pan & zoom the board — wallet only needed to post.',
    x: 280,
    y: 320,
    author: '0xDemo000000000000000000000000000000000003',
    color: 'blue',
    timestamp: 1710007200,
  },
  {
    id: 'demo-4',
    content: 'Base Sepolia · permanent sticky notes',
    x: 620,
    y: 260,
    author: '0xDemo000000000000000000000000000000000004',
    color: 'green',
    timestamp: 1710010800,
  },
  {
    id: 'demo-5',
    content: 'Welcome 👋 browse first, connect when you want to write.',
    x: 80,
    y: 420,
    author: '0xDemo000000000000000000000000000000000005',
    color: 'purple',
    timestamp: 1710014400,
  },
];
