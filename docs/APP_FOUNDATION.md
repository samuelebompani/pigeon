# App foundation: guide for screens

One codebase (Expo Router) for Android, iOS and web. Screens live in `apps/mobile/app/`, everything they need in
`apps/mobile/src/`. Import from `src/ui`, `src/data`, `src/i18n`.

## Rules

1. **Data only through hooks and actions.** No `fetch`, no `api()` in new screens.
2. **Colours only from the theme**: `useTheme()` or `makeStyles()`. The static `colors` in `src/theme.ts` is always
   light and exists only for old screens. Delete its use when you rewrite a screen.
3. **Every word through `t()`**, in both languages. Put keys in `src/i18n/<area>.ts`; a test compares the two.
4. **Never import an optional native module at the top of a file.** Use the loaders in `src/native-modules.ts`
   (`getImagePicker()`, `getVideo()`, ...), which return `null` when the module is missing. A test enforces it.
5. No `window.confirm`, no `Alert`: use `useDialog()`.
6. Everything tappable is at least 44 px and has an accessibility label.
7. Memoise list rows and pass them stable props. Unchanged messages and conversations keep their identity.
8. Leave a screen with `goBack(router)`, open a chat with `openChat(router, chatId)` (`src/navigation.ts`).

## A chat screen in short

```tsx
const chatId = Number(useLocalSearchParams<{ id: string }>().id);
const { info, loading, error, gone, reload } = useChat(chatId);   // opens, loads, stays fresh
const { messages, hasMore, loadOlder, firstUnreadId } = useMessages(chatId);
const [draft, setDraft] = useDraft(chatId);                       // survives leaving and restarting
const typing = useTyping(chatId);                                 // UserV2[]
const focused = useIsFocused();
const visible = useAppVisible();                                  // src/lifecycle.ts
useMarkRead(chatId, focused && visible);
useEffect(() => { if (focused) { setFocusChat(chatId); return () => setFocusChat(null); } }, [focused, chatId]);

letters.send(chatId, { content, replyTo, mentions });           // import { messages as letters } from data
```

- `setFocusChat` (`src/realtime.tsx`) stops push and banners for the chat on screen. Forgetting it means double alerts.
- `gone` means the chat no longer exists for this user: leave the screen.
- `info` is discriminated: `info.kind === 'direct'` gives `partner`, `'group'` gives `group` and `members`.
  `partner` is `null` in groups.

## Hooks (`src/data`)

| Hook | Gives |
| --- | --- |
| `useHome()` | `conversations` (pinned first), `incoming`, `outgoing`, `totalUnread`, `loaded`, `refreshing`, `error`, `refresh()` |
| `useConversation(id)` | one row; re-renders only when it changes |
| `useChat(id)` | `info`, `loading`, `error`, `gone`, `reload()` |
| `useMessages(id)` | `messages` oldest first, `hasMore`, `loadingOlder`, `loadOlder()`, `firstUnreadId` |
| `useMessageKeys(id)` + `useMessage(id, key)` | the same for very long lists: a reaction re-renders one row |
| `useDelivery(id, message)` | `sending`, `failed`, `sent`, `delivered`, `read` for my own messages |
| `useUploadProgress(message)` | 0 to 1 while uploading, else `null` |
| `useMarkRead(id, active)`, `useDraft(id)`, `useTyping(id)`, `usePresence(userId)`, `useOnline()` | |
| `useNest(id)` | `nest` (pigeon, progress, candidates), `loading`, `error`, `refresh()` |
| `useSettings()` | `me`, `update(patch)`, `theme`, `setTheme`, `locale`, `setLocale` |
| `useRealtime(handler)` | raw events, for what the store does not keep: petting, secret chats |

## Actions (`src/data`)

`messages`, `chats`, `groups`, `nest`, `secret`, `uploadAvatar`. They throw `ApiRequestError`:

```tsx
const errorText = useErrorText();
const { showToast } = useToast();
try { await chats.mute(chatId, until); } catch (err) { showToast(errorText(err), { tone: 'error' }); }
```

- **`messages.send` never fails and never waits.** The bubble appears at once with `message.pending`, is saved on disk and
  goes out in order. For `pending.state === 'failed'` offer `messages.retry(clientId)` and `messages.discard(clientId)`.
  `pending.unsaved` means the device could not store it: show `chat.delivery.unsaved` under the bubble (a toast appears too).
- Use `message.key` as the React key: it does not change between "sending" and "sent".
- Files: `send(chatId, { attachment: { kind, uri, mime, name, width, height, durationMs, thumbUri } })`. **Shrink photos and
  make `thumbUri` before sending** (`getImageManipulator()`); the data layer uploads what it is given.
- Server paths need `mediaUrl(url)`. With `expo-image` set `cacheKey` to the part before `?`, because the signature changes.
- Before logout check `messages.waiting()`: unsent messages are deleted with the cache.
- `chats.loadUntil(chatId, messageId)` loads history up to a search hit or a quoted message.
- In a group `chats.report` needs `userId` or `messageId`.

## Offline

Home, drafts, nests and the last 100 messages of each opened or recent chat come from SQLite (IndexedDB on the web), then
from the server. Logout, expired session and account change wipe everything, the vault included.

## UI kit (`src/ui`)

| Component | Notes |
| --- | --- |
| `Screen` | root of every screen; `edges`, `maxWidth`, `tone="clear"` for content on the sky |
| `Header` | `title`, `subtitle`, `left`, `right`, `onPressTitle`, `large` for tab roots, `back={false}` |
| `Txt` | `variant` hero, title, heading, body, label, small, caption; `color` is a theme name |
| `Press` | base of everything tappable; `effect`, `feedback` |
| `Button`, `IconButton` | `variant` primary, secondary, soft, pink, ghost, danger, success; `loading`; `IconButton` needs `label` |
| `Field`, `SearchField` | label, hint, error, counter; password show/hide built in |
| `KeyboardScrollView`, `KeyboardArea`, `BottomInset` | forms; chat screens (`KeyboardArea` around list and composer, `BottomInset` under the composer) |
| `Sheet` | `visible`, `onClose`, `title`, `footer`; `scroll={false}` if it contains a list |
| `Menu` | `items`, `header` (reaction bar), `anchor={{ x, y }}` for a right click on wide windows |
| `useDialog()` | `await confirm({ title, body, danger })`, `alert`, `prompt` |
| `useToast()` | `showToast(text, { tone })` |
| `Avatar`, `UserAvatar`, `ChatAvatar` | badge, person (`presence` adds the dot), any conversation |
| `ListRow`, `Section`, `Switch`, `Segmented`, `Badge`, `ProgressRing`, `Skeleton`, `SkeletonRows`, `EmptyState` | |
| `BubbleBoundary` | wrap each message bubble: one bad message must not close the chat |
| `useVoicePermission()`, `VoiceRecorder` | ask, then show the recorder in place of the text field; `onDone(recording or null)` |
| `useWide()`, `useReducedMotion()`, `useTwoPane()` | |

```tsx
const useStyles = makeStyles(({ colors, radius }) => ({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg },
}));
```

Text on a colour uses its partner: `onPrimary` on `primary`, `onPink` on `pink`, `onBubbleMine` on `bubbleMine`. Add new pairs
to `TEXT_PAIRS` in `src/palette.ts`; a test asks for at least 4.5:1. Teal is the main colour, pink the accent.

**Voice playback:** `togglePlayback`, `usePlayback`, `seekPlayback`, `setPlaybackRate` in `src/audio.ts`. One player for the
whole app; do not call `useAudioPlayer` in a bubble.

**Pigeon:** `Pip` moves, `PipPoster` is a still picture. Use the still one in lists, pickers and empty states.

## Wide windows

From 900 px on the web there is a rail on the left. The chat list appears next to the chat once the home screen registers it
at module level, from a file imported by `app/(app)/_layout.tsx`:

```tsx
setListPane(ChatList); // gets { selectedChatId }
```

Then `useTwoPane()` is true and `home.tsx` should show `EmptyState` with `shell.pickChat` instead of a second list.

## Texts

`t('chat.send')` is typed. Plurals: define `x_one` and `x_other`, call `t('x', { count })`. `tx(key)` accepts any string and is
only for keys built from server data. Existing helpers: `useErrorText()`, `messagePreview(message, t)`, `chatTitle`,
`displayName`, `src/format.ts`.

## Navigation and links

- Screens under `app/(app)/` mount only with a session. Public ones: `login`, `register`, `recover`, `legal`. Others go to
  `login` first and come back afterwards.
- `pigeon://invite/CODE` and `https://<server>/invite/CODE` open `app/(app)/invite/[code].tsx` (to be written by the groups
  screens). Build links with `groups.inviteLink(code)`.
- Tabs are listed once in `useTabItems()` (`src/ui/TabsShell.tsx`).

## Pigeon data

From `@pigeon/shared`: `diaryText(entry, locale)`, `pigeonAccessoryZones()`, `lockedAccessories`, `sceneryLevel`,
`souvenirName`, `PET_COOLDOWN_S`, `PIGEON_NAME_MAX`. `xp`, `levelXp` and `nextLevelXp` are running totals:

```ts
const fraction = (xp - levelXp) / (nextLevelXp - levelXp);
```

## Push

`getPushStatus()` returns `enabled`, `off`, `denied`, `unavailable` or `needsInstall` (iPhone browser: the app must be added to
the home screen first). `enablePushOnDevice()` must be called from a tap. `clearChatNotifications(chatId)` when a chat opens.

## Secret chats

```tsx
const { status, manager, chats, error } = useSecretChats();   // status: off, ready, unavailable
const { messages, loading } = useSecretMessages(chatId);      // in memory only while mounted
try { await manager?.send(chatId, text); } catch (err) { showToast(errorText(err), { tone: 'error' }); }
```

- Read `src/secret/README.md`: the screen must say what is protected and what is not, and invite people to compare the
  safety number. With `status === 'unavailable'` explain it and leave the rest of the app alone.
- The foundation starts one instance per signed-in user and destroys it on logout, account deletion, account switch and
  expired session. Do not create another with `createSecretChats`.
- Nothing about a secret chat goes in `console`, the normal store, drafts, notifications or the account export.
- Random numbers for keys: `getRandomValues`, never `getRandomBytes` of expo-crypto.

## Content-Security-Policy (web)

The server sends `script-src 'self'`: no inline `<script>`, no `eval`, no scripts, fonts or styles from other sites.
`scripts/inject-pwa.mjs` writes its start-up code to files and stops the export if inline code is left in `index.html`.

`localDb.set()` may lose a write silently. For anything the server does not have yet use `localDb.save()`, which resolves
`true` only once the value is on disk.

## Checks

```sh
npm run typecheck -w @pigeon/mobile
npm test -w @pigeon/mobile
npm run export:web -w @pigeon/mobile
```
