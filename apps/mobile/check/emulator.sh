#!/usr/bin/env bash
# Builds the app against a pretend website and uses it on an emulator. For GitHub's Linux machines.
set -euo pipefail
FOLDER="$RUNNER_TEMP/check"
IMAGE='system-images;android-34;google_apis;x86_64'
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
# Otherwise the tool that makes the emulator and the one that runs it can use different folders.
export ANDROID_AVD_HOME="$RUNNER_TEMP/avd"
mkdir -p "$FOLDER" "$ANDROID_AVD_HOME"

node check/website.ts "$FOLDER" &
WEBSITE=$!
for _ in $(seq 20); do [ -s "$FOLDER/key.txt" ] && break; sleep 0.5; done
ACADMATE_API=http://127.0.0.1:4798 ACADMATE_LICENCE_PUBLIC_KEY="$(cat "$FOLDER/key.txt")" npm run build
npx cap sync android
(cd android && ./gradlew --no-daemon -q assembleDebug)

# Lets the emulator use the machine's own processor.
echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm.rules > /dev/null
sudo udevadm control --reload-rules && sudo udevadm trigger --name-match=kvm
(yes 2> /dev/null || true) | sdkmanager --install emulator platform-tools "$IMAGE" > /dev/null
echo no | avdmanager create avd --force -n check -k "$IMAGE" -d pixel_5
emulator -avd check -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect > "$FOLDER/emulator.log" 2>&1 &
EMULATOR=$!
for i in $(seq 150); do
  [ "$(timeout 5 adb shell getprop sys.boot_completed 2> /dev/null | tr -d '\r')" = 1 ] && break
  if [ "$i" = 150 ] || ! kill -0 "$EMULATOR" 2> /dev/null; then echo 'The emulator did not start.'; tail -40 "$FOLDER/emulator.log"; exit 1; fi
  sleep 2
done
adb shell settings put global window_animation_scale 0

adb install -r android/app/build/outputs/apk/debug/app-debug.apk
# The phone's own 127.0.0.1 then reaches the pretend website here.
adb reverse tcp:4798 tcp:4798
adb shell am start -n ng.com.acadmate.app/.MainActivity
timeout -k 10 600 node check/app.ts "$FOLDER" "$WEBSITE" || { timeout 30 adb logcat -d | grep -iE 'capacitor|chromium|AndroidRuntime' | tail -60; exit 1; }
