import { useChatStore, ChatMessage } from '../src/store/useChatStore';

const pending: ChatMessage = { id: 'temp-1', senderId: 'driver', senderRole: 'DRIVER', plainText: 'Ya llegué', createdAt: '2026-09-10T10:00:00Z', status: 'PENDING' };
describe('chat acknowledgements', () => {
  beforeEach(() => useChatStore.getState().clearAll());
  it('keeps the outgoing bubble when the server preserves its client ID', () => {
    const store = useChatStore.getState();
    store.addMessage('trip', pending, true);
    store.updateMessageId('trip', pending.id, pending.id, 'SENT');
    expect(useChatStore.getState().messagesByOrder.trip).toEqual([expect.objectContaining({ id: pending.id, status: 'SENT', renderKey: pending.id })]);
  });
  it('keeps one stable bubble when the server changes the ID and history refreshes', () => {
    const store = useChatStore.getState();
    store.addMessage('trip', pending, true);
    store.updateMessageId('trip', pending.id, 'server-1', 'SENT');
    store.setMessages('trip', [{ ...pending, id: 'server-1', status: 'SENT' }]);
    expect(useChatStore.getState().messagesByOrder.trip).toEqual([expect.objectContaining({ id: 'server-1', renderKey: pending.id, status: 'SENT' })]);
  });
  it('does not mistake a second identical pending message for confirmation', () => {
    const store = useChatStore.getState();
    store.addMessage('trip', pending, true);
    store.addMessage('trip', { ...pending, id: 'temp-2' }, true);
    expect(useChatStore.getState().messagesByOrder.trip.map(m => m.status)).toEqual(['PENDING', 'PENDING']);
  });
  it('keeps a newly confirmed message when an older history request finishes', () => {
    const store = useChatStore.getState();
    store.addMessage('trip', pending, true);
    store.updateMessageId('trip', pending.id, pending.id, 'SENT');
    store.setMessages('trip', []);
    expect(useChatStore.getState().messagesByOrder.trip).toHaveLength(1);
  });
});
