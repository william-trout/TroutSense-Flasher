# XM126 Web Flasher

MCUmgr firmware programming over USB. Standalone browser utility for the XM126 via the XB122 FTDI USB-UART bridge (0403:6015). Version 0.1.0 is diagnostic-only: no upload, erase, confirm or reset commands.

## Deploy

Serve `index.html` from an HTTPS origin. In GitHub Pages settings, select Deploy from a branch, `main`, `/ (root)`, if the plan supports private-repository Pages. Private source does not necessarily imply private site access. No build step or external dependencies.

## Android test

1. Close Serial USB Terminal and connect XB122 with a USB data cable.
2. Open the HTTPS page in Chrome for Android, not an embedded browser.
3. Press Connect XB122 and grant access. Check FTDI initialization.
4. Hold DFU, press and release RESET, then release DFU.
5. Press Test Bootloader. A matching CRC-valid SMP response confirms bidirectional framed transport, not necessarily successful image listing (payload is logged but not decoded).
6. Copy the log for review.

Uses WebUSB bulk transfers and FT-X vendor requests at 115200 8N1, base64 SMP framing, CRC-16/XMODEM and read-only SMP v1 image group 1 command 0. Not yet tested on physical hardware. Investigate USB and boot mode before implementing firmware writes.

References: https://docs.mcuboot.com/serial_recovery.html ; https://docs.zephyrproject.org/latest/services/device_mgmt/smp_transport.html ; https://www.intra2net.com/en/developer/libftdi/documentation/ftdi_8c_source.html
