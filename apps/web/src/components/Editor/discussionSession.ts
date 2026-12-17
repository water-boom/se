import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

export type DiscussionQuote = {
  from: number;
  to: number;
  text: string;
  doc: ProseMirrorNode;
};

type Entry = { text: string; revision: number };
type Draft = Entry & { quote: DiscussionQuote | null };
export type DiscussionWrite =
  | { kind: 'post' }
  | { kind: 'reply' | 'resolve' | 'delete'; id: string };

type Ticket = {
  action: DiscussionWrite;
  draft: Draft;
  reply?: Entry;
};

type State = {
  draft: Draft;
  replies: Readonly<Record<string, Entry>>;
  pending: DiscussionWrite | null;
  error: string;
};

// One volatile session per mounted author/document. Never serialize draft text or quotes.
export function createDiscussionSession() {
  let state: State = { draft: { text: '', quote: null, revision: 0 }, replies: {}, pending: null, error: '' };
  let current: Ticket | null = null;
  const listeners = new Set<() => void>();
  const update = (next: State) => {
    state = next;
    for (const listener of listeners) listener();
  };
  const changeDraft = (patch: Partial<Pick<Draft, 'text' | 'quote'>>) => {
    update({ ...state, error: '', draft: { ...state.draft, ...patch, revision: state.draft.revision + 1 } });
  };

  return {
    getSnapshot: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    changeText: (text: string) => changeDraft({ text }),
    changeQuote: (quote: DiscussionQuote | null) => changeDraft({ quote }),
    changeReply: (id: string, text: string) => {
      const previous = state.replies[id];
      update({
        ...state,
        replies: { ...state.replies, [id]: { text, revision: (previous?.revision || 0) + 1 } },
      });
    },
    begin: (action: DiscussionWrite): Ticket | undefined => {
      const reply = action.kind === 'reply' ? state.replies[action.id] : undefined;
      if (current || (action.kind === 'post' && !state.draft.text.trim())
        || (action.kind === 'reply' && !reply?.text.trim())) return;
      // Lock synchronously before rendering either composer again.
      current = { action, draft: state.draft, reply };
      update({ ...state, pending: action, error: '' });
      return current;
    },
    settle: (ticket: Ticket, outcome: { ok: true } | { ok: false; message: string }) => {
      if (ticket !== current) return;
      current = null;
      const { action } = ticket;
      let { draft, replies } = state;
      if (outcome.ok && action.kind === 'post' && draft.revision === ticket.draft.revision) {
        draft = { text: '', quote: null, revision: draft.revision + 1 };
      }
      if (outcome.ok && action.kind === 'reply' && replies[action.id]?.revision === ticket.reply?.revision) {
        const next = { ...replies };
        delete next[action.id];
        replies = next;
      }
      update({ ...state, draft, replies, pending: null, error: !outcome.ok && action.kind === 'post' ? outcome.message : '' });
    },
  };
}

export type DiscussionSession = ReturnType<typeof createDiscussionSession>;
