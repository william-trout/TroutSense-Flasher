# XM126 Web Flasher

Standalone WebUSB utility for the XM126 and XB122 FTDI bridge (0403:6015). Serve the root from GitHub Pages over HTTPS; no build dependencies.

## Android use

1. Close Serial USB Terminal. Open the site in Edge or Chrome for Android, connect XB122, grant USB access.
2. Hold DFU, press and release RESET, release DFU. Press Test Bootloader. v0.1 successfully received an image list on actual XM126 hardware in Edge Android.
3. In v0.2 select the XM126 `.signed.bin` application file (not merged.hex or the BLE zip). Local validation checks MCUboot header, hash and signature TLV presence, not signature authenticity or board compatibility. Confirm the target and press Flash Firmware. Default serial recovery can overwrite the primary application slot.
4. Keep USB connected and the browser in the foreground. The utility sends 256-byte chunks and checks each acknowledged offset. No automatic retries on errors. If stopped or failed, do not reset into potentially incomplete firmware; stay in recovery and review the log.
5. Reset Device is enabled only if MCUboot reports the matching primary-slot image hash after upload. Check BLE advertising after resetting. The uploader is experimental and not yet tested on physical hardware.

Uses SMP v1 serial framing with base64, CRC-16/XMODEM and <=127-byte frames. No uploads to a server. References: https://docs.mcuboot.com/serial_recovery.html ; https://docs.zephyrproject.org/latest/services/device_mgmt/smp_transport.html
