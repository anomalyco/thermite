# Third-party notices

Thermite embeds parts of [Blood](https://github.com/anomalyco/blood)
(HTTP, TLS, TLS I/O, TAR, XML, ZIP and the standard library) and [PsychoScript](https://github.com/anomalyco/psychoscript)
(the JavaScript runtime and regex engine). See `blood/vendor.lock.json` for
the source revisions and `blood/scripts/vendor/` for patches and the MIT
and Unicode notices. Binary archives include these as `VENDOR-LICENSE` and
`UNICODE-LICENSE.txt`. They apply to the corresponding dependencies.

Thermite also vendors `bwasm` (`core/`, MIT license, Copyright (c) 2026 Kit Langton)
under `blood/pkg/bwasm/`; see `blood/pkg/bwasm/VENDORED.md` and `blood/pkg/bwasm/LICENSE`.

The Linux static build also links GNU libc. See `blood/release/README.md`
for build, linking and platform requirements. GNU libc is distributed under
the [GNU Lesser General Public License](https://www.gnu.org/licenses/old-licenses/lgpl-2.1.html).

Cloud plugins are separate source folders under `plugins/`.
