# My bookshelf

A personal reading tracker drawn as a walnut bookcase. Books sit on three shelves (currently reading, read, want to read); click one to see its cover, rate it out of 5 in half stars, set when you finished it and keep notes.

- **Add a book:** search by title, author or ISBN. Results, covers and page counts come from [Open Library](https://openlibrary.org).
- **Spines:** each spine uses the book's own title lettering, cut from its cover. The site reads the cover in your browser to find the title (using [tesseract.js](https://github.com/naptha/tesseract.js), in `vendor/`). When it can't, open the book and choose *Mark it on the cover myself*, or pick one of 14 typefaces. Spine colours also come from the cover.
- **Goodreads:** export your library from Goodreads (My Books → Import and export → Export library) and import the CSV here. Missing covers are looked up automatically.
- **Saving:** everything is stored in your browser. Use Export backup to keep a copy or move to another device, and Import to restore it.

No build step: it's plain HTML, CSS and JavaScript, served by GitHub Pages.
