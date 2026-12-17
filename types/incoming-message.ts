export type IncomingMessage = {
  id: string;
  sender: string;
  body: string;
  date: string;
  receivedAt?: number;
  sourceKind?: 'screenshot';
  sourceUri?: string;
};