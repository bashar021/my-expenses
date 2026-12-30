#!/bin/sh
# For an Android 11 emulator without KVM: keeps its system from restarting itself because it is slow.
# Run once per phone (the setting stays), then restart the phone. `node test/calm.js` beside the tests holds off the watchdog.
adb shell 'device_config put connectivity always_ratelimit_networkstack_crash true; device_config put connectivity min_uptime_before_crash 86400000; device_config put connectivity min_crash_interval 86400000; settings put global hide_error_dialogs 1'
