## Workspace views

Chat View remains the default chat-first layout. Editor View keeps the same active conversation and composer mounted, alongside a dedicated vertical activity rail, single left navigation sidebar, central tabbed editor, and collapsible right AI panel.

- The rail offers Chats, Explorer, Search, Source Control and an independent Settings action. Clicking an active activity collapses its sidebar without hiding the rail.
- Chats reuses the existing thread/project history within a full-height SoftSurfaceUI Sidebar context. The right history button selects the same left Chats section; conversation content stays visible. Settings appears only once.
- Explorer uses V1-inspired compact 32px rows, folder indentation, type icons, and selected accent. A folder picker allows read-only previews of local text files in Monaco; tabs support selection, closing, horizontal scrolling and keyboard navigation. Generated dependency/build folders are omitted from the tree; binary files and files above 2 MiB are not previewed.
- Sidebar width can be resized on desktop and the chat panel can be collapsed separately. Narrow windows stack the editor and chat without resize animation.

This is a first iteration. The folder snapshot is session-local, does not watch files or write changes, and is not linked to a persistent project. Real editing and saving, workspace search, Git operations, terminal management/docking, agent runtime, and durable conversation storage remain pending. Terminal placement should remain independent of workspace mode.
