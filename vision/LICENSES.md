# Сторонние компоненты AI Vision

Исполняемые сторонние файлы и шрифты находятся в `vendor/`. Пакеты для разработки не требуются.

| Компонент | Поставка и лицензия |
| --- | --- |
| [Tesseract.js 6.0.1](https://github.com/naptha/tesseract.js/tree/v6.0.1) | `dist/tesseract.min.js`, `dist/worker.min.js` и их уведомления `.LICENSE.txt`. Apache-2.0 |
| [Tesseract.js-core 6.0.0](https://www.npmjs.com/package/tesseract.js-core/v/6.0.0) | Две сборки LSTM со встроенным WebAssembly, обычная и SIMD. Apache-2.0 |
| [Русская](https://www.npmjs.com/package/@tesseract.js-data/rus/v/1.0.0) и [английская](https://www.npmjs.com/package/@tesseract.js-data/eng/v/1.0.0) модели | Пакеты @tesseract.js-data версии 1.0.0 (MIT по метаданным npm), подкаталог `4.0.0_best_int`. Использованы только данные Tesseract. См. [лицензию данных](https://github.com/tesseract-ocr/tessdata/blob/main/LICENSE) Apache-2.0 |
| [Manrope Variable 5.2.6](https://www.npmjs.com/package/@fontsource-variable/manrope/v/5.2.6) | Два файла WOFF2 из пакета Fontsource, latin и cyrillic. SIL OFL 1.1, текст в [Manrope-OFL.txt](vendor/Manrope-OFL.txt) |

Полный текст [Apache-2.0](vendor/Apache-2.0.txt). В сборках Tesseract.js имеются сторонние модули. В каталоге vendor сохранены уведомления сборщика и тексты для regenerator-runtime, zlib.js, buffer, is-url (MIT), ieee754 (BSD), wasm-feature-detect и idb-keyval (Apache-2.0). Лицензии сторонних компонентов относятся к соответствующим файлам.

Иллюстрация сканирования, знак приложения, пиктограммы в разметке и PNG для установки подготовлены для этого проекта.
