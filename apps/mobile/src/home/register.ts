// Side effect import, from app/(app)/_layout.tsx: puts the chats on the left of wide windows.
import { setListPane } from '../ui';
import { ChatList } from './ChatList';

setListPane(ChatList);
