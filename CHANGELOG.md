# Changelog

All notable changes to the FileVista widget are documented in this file.

## [1.3.1] - 2026-12-28

### Fixed

- **PDFs failed to open in Mendix 11 with the React client** ("Setting up fake worker failed: Failed to fetch dynamically imported module"). The React client moves the widget script to another folder, so the PDF worker was looked up in the wrong place. The widget now finds it in both the React and the classic client.

## [1.3.0] - 2026-12-08

### Added

- **Theme setting** (new *Appearance* tab): choose **Modern** (the current look, default) or **Classic**.
  - **Classic** looks like a browser's built-in PDF viewer: one dark toolbar with the file name (or the Header Text) on the left; the page box ("1 / 12", or slides for presentations), zoom −/+, fit to view and rotate in the middle; and search, reload, fullscreen, download and print on the right. Pages are shown on a dark background. With *Page navigation* set to *Buttons*, previous/next arrows appear around the page box.
- **Print**: prints the file without the rest of the page. PDFs use the browser's own PDF printing (all pages). Presentations print one slide per page. Images, Word documents, the worksheet on screen and text or code files can also be printed. Not available for video and audio.
- **Rotate**: turns PDF pages, images and slides 90° counterclockwise per click. Search highlights stay in place on turned PDF pages. Rotation only changes the view, not the file.
- **Download**: saves the file under its own name, for every file type.
- **Show print button**, **Show rotate button**, **Show download button** (Yes/No, default No): add these buttons to the Modern toolbar. The Classic theme always shows them, so Studio Pro hides these settings when Classic is selected.
- Studio Pro's design mode now shows the chosen theme and buttons.

### Fixed

- **Zooming long PDFs no longer slows down or crashes the page.** Every zoom step used to redraw several pages at full screen resolution with no upper limit, which on long, image-heavy documents could use up the browser's memory. Now at most two pages are drawn at a time, each page has a memory limit, pages that scroll out of view release their memory, and fewer pages are prepared ahead of time. Zooming also no longer rebuilds each page's text for search and selection.

## [1.2.4] - 2026-12-03

### Added

- **Page navigation setting** (new *Navigation* tab): choose how users move through the pages of a PDF or the slides of a presentation.
  - **Scroll** (default): all pages or slides are shown one below the other in a single scroll area. The footer shows the current page ("Page 4 of 12" or "Slide 2 of 4"), and Page Up/Page Down and the arrow keys jump between pages. Only pages on or near the screen are drawn, so long documents stay fast.
  - **Buttons**: one page or slide at a time, with Previous/Next buttons and a page number box, as in earlier versions.
  - Widgets that are already placed in a page switch to **Scroll**. Set the property to **Buttons** to keep the previous behaviour.
- **Keyboard zoom**: while the widget has focus or is in fullscreen, Ctrl and +, − or 0 (Cmd on macOS, main keyboard or number pad) zoom the document in, out or back to 100%, and the zoom value in the toolbar updates. Before, these keys zoomed the whole browser page.
- **Mouse and touchpad zoom**: Ctrl + mouse wheel or a touchpad pinch over the widget zooms the document instead of the browser page.

### Changed

- **Smooth zooming**: zooming no longer redraws every page at each step. Pages are resized immediately while you zoom and redrawn sharply once you stop, without a white flash. A pinch follows your fingers smoothly, and one mouse-wheel notch is about one zoom step.
- **Your place stays in view while zooming**: the part of the document in the middle of the viewer stays there, and the top of the document stays at the top. This applies to PDFs, presentations, Word documents and images.
- **Search in scroll mode**: search scrolls to the page that contains the match and highlights matches on every page that is on screen.

## [1.2.3] - 2026-12-02

### Added

- **Find in document**: press Ctrl+F (Cmd+F on macOS), or click the new search button in the toolbar, to open FileVista's own search bar. The browser's find bar could not see text in PDFs and presentations, because they are drawn as images. The search bar looks and works the same for every file type: it shows "3 of 12", Enter or F3 goes to the next match, Shift+Enter or Shift+F3 to the previous one, and Esc closes it. Search ignores upper and lower case and wraps around at the end.
  - **PDF**: searches every page, opens the page with the match and highlights it. Highlights stay in place when you zoom. Page text can now also be selected and copied.
  - **Word**: highlights every match and scrolls to the current one.
  - **Spreadsheets**: searches the worksheet on screen, skipping row numbers and column letters.
  - **Text and code**: highlights every match, skipping line numbers.
  - **Presentations**: jumps to the slide that contains the match. Words on the slide are not highlighted.
  - Images, video and audio have no text to search, so the search button is disabled for them.
- **MKV and M4V videos** can now be played. Most MKV files play in Chrome and Edge; Safari does not support MKV.

### Changed

- **Clearer message when no file can be shown**: "No file selected" now appears only when no file is configured. When Mendix cannot provide the object's file, FileVista shows "File not available", with the usual causes: the object is not saved yet, the upload did not finish, or the user role cannot read it. A file without stored content shows "File has no content". The details are also written to the browser console.

## [1.2.2] - 2026-11-30

### Changed

- **New Reload icon**: the Reload button in the toolbar has a new icon, two curved arrows forming a circle, drawn in FileVista blue (#1877F2). The icon keeps its exact size and line weight on every screen size.

## [1.2.1] - 2026-11-29

### Fixed

- **PDF preview error "a.toHex is not a function"**: PDFs failed to open in browsers that do not yet support the newest JavaScript APIs (such as `Uint8Array.prototype.toHex`). The widget now uses PDF.js's polyfilled legacy build for both the viewer and its worker.

## [1.2.0] - 2026-11-25

### Added

- **Height setting** (new *Dimensions* tab): choose *Pixels*, *Percentage of parent* or *Percentage of viewport*. Default is 600 px. Content larger than the viewer now scrolls inside it.
- **Zoom indicator** in the toolbar showing the current zoom level. Click it to reset to 100%.
- **PDF page box**: type a page number to jump to it.
- **Keyboard navigation** for PDF and presentations: Arrow Left/Right and Page Up/Down.
- **Footer** on every viewer showing page, slide, line or row counts and the current zoom.
- The widget now applies the *Class* and *Style* set in Studio Pro.
- Design-mode preview in Studio Pro now shows the styled widget.

### Changed

- **One consistent layout for every file type**: the same frame, control bar, scroll area, footer, loading spinner and error/"not supported" messages.
- **One zoom control for all viewers.** The toolbar zoom now uses fixed steps from 50% to 300%. 100% means actual size, shrunk to fit the frame when needed.
  - PDF and presentations are re-drawn at the new size, so they stay sharp when zoomed.
  - Zoom is disabled for audio, video and unsupported files.
- **Image viewer**: its own zoom, Fit and 100% buttons were removed in favour of the toolbar zoom. Rotate left/right remain.
- **Spreadsheet viewer**: sheet tabs are shown only for workbooks with more than one sheet. The "rows limited" notice now appears only on sheets that were actually cut off.
- **Presentation viewer**: its separate zoom controls were removed in favour of the toolbar zoom.
- All viewers download files the same way, with the same security check, a 60-second timeout and clearer error messages.

### Fixed

- **DOCX documents zoomed out of the widget frame.** The document now scrolls inside the viewer at any zoom level.
- **DOCX pages were never fitted to the viewer width or styled**: the CSS targeted the wrong class names.
- **Zoom was applied twice** on images and presentations: the viewer's own zoom multiplied with the toolbar zoom.
- **PDF zoom had no visible effect** above 100%, and quick page changes could fail with a "canvas already in use" error.
- **Viewers kept old state when the file changed**: for example, an image error stayed after switching files. Zoom now also resets to 100% for a new file.
- **Video and audio errors were never reported**, and changing the file did not reload the player.
- **Duplicate element IDs** when several FileVista widgets were on the same page.
- **Code highlighting** lost its colours after the first line of multi-line comments and strings.
- **"No file selected"** flashed briefly while the file was still loading.

### Upgrade notes

- Previously the widget used `height: 100%`. After upgrading it is **600 px high by default**. To keep the old behaviour, set *Height unit* to *Percentage of parent* and *Height* to 100. This only works when the parent container has a fixed height.
- Run *App → Synchronize App Directory* in Studio Pro after replacing the `.mpk`.

## [1.1.0]

- Viewer toolbar controls (zoom, reload, fullscreen) and configurable header text.
