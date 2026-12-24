import type React from 'react';
import type { Row } from './rows';

export type MessageListHandle = {
  /** Brings a row into view, a little above the middle. */
  scrollToRow: (key: string) => void;
  scrollToEnd: (animated: boolean) => void;
};

export type MessageListProps = {
  /** Oldest first. */
  rows: Row[];
  renderRow: (row: Row) => React.ReactNode;
  hasMore: boolean;
  onLoadOlder: () => void;
  /** True while the newest message is in view. */
  onAtEnd: (atEnd: boolean) => void;
  /** Above the oldest row: spinner, start of the conversation. */
  head: React.ReactNode;
  /** Below the newest row: who is typing. */
  tail: React.ReactNode;
  ref?: React.Ref<MessageListHandle>;
};
