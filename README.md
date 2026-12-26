# XM126 Web Flasher

Standalone WebUSB utility for the XM126 and XB122 FTDI bridge (0403:6015). Serve the root from GitHub Pages over HTTPS; no build dependencies.

## Android use

1. Close Serial USB Terminal. Open the site in Edge or Chrome for Android, connect XB122, grant USB access.
2. Hold DFU, press and release RESET, release DFU. Press Test Bootloader. v0.1 successfully received an image list on actual XM126 hardware in Edge Android.
3. In v0.2 select the XM126 `.signed.bin` application file (not merged.hex or the BLE zip). Local validation checks MCUboot header, hash and signature TLV presence, not signature authenticity or board compatibility. Confirm the target and press Flash Firmware. Default serial recovery can overwrite the primary application slot.
4. Keep USB connected and the browser in the foreground. The utility sends 256-byte chunks and checks each acknowledged offset. No automatic retries on errors. If stopped or failed, do not reset into potentially incomplete firmware; stay in recovery and review the log.
5. Reset Device is enabled only if MCUboot reports the matching primary-slot image hash after upload. Check BLE advertising after resetting. The uploader is experimental and not yet tested on physical hardware.

Uses SMP v1 serial framing with base64, CRC-16/XMODEM and <=127-byte frames. No uploads to a server. References: https://docs.mcuboot.com/serial_recovery.html ; https://docs.zephyrproject.org/latest/services/device_mgmt/smp_transport.html


## ESP32-S3 relay flasher 0.5.10

Normal updates preserve and verify ownership, Wi-Fi and Cloud settings. For an intentionally clean bench installation, select **Erase all relay settings (factory reset)**, acknowledge the separate confirmation, and flash the complete verified firmware package. The chip is erased before the images are installed and the NVS region must verify blank before boot. This does not change the existing Cloud device registration or release its ownership code. Program a valid Cloud-issued ownership code after resetting.

For an already provisioned relay running the 0.1.14 hotspot-test firmware, open the normal USB serial monitor, enter its existing ownership code and click **Activate Setup Hotspot**. This sends the authenticated firmware command over USB and restarts the relay without erasing its existing settings. Monitoring may temporarily stop during hotspot setup; check the serial log for acceptance or rejection.

## 0.5.12 / relay 0.1.16
Do not program an ownership code as part of new relay production flashing. A factory-reset 0.1.16 relay automatically advertises its MAC-based setup network and Tank Monitor handles Wi-Fi before authenticated ownership registration. The older USB password button is retained only for compatibility with 0.1.15.
