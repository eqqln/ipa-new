#!/bin/bash
# ============================================================
# 极跃服务器管家 — Mac 本地一键编译签名 IPA
# 用法：在有 Xcode 的 Mac 上执行  bash build-ipa.sh
# 前置：Xcode 已安装、Apple ID 已登录（个人免费证书即可真机安装）
# ============================================================
set -e
cd "$(dirname "$0")"

APP="App"
SCHEME="App"
PROJECT="ios/App/App.xcworkspace"   # SPM 集成后应使用 xcworkspace
if [ ! -d "$PROJECT" ]; then
  PROJECT="ios/App/App.xcodeproj"   # 兼容仅 pbxproj 的情况
fi
OUT="build/ipa"
TEAM="${DEV_TEAM:-}"                # 可环境变量注入开发团队 ID
SIGN_IDENTITY="${SIGN_IDENTITY:-iPhone Developer}"

echo "==> [1/5] 检查环境"
xcodebuild -version
echo "    工程: $PROJECT"

echo "==> [2/5] 清理旧产物"
rm -rf build/ build.ipa 2>/dev/null || true
mkdir -p "$OUT"

echo "==> [3/5] 安装依赖 & 同步 web 资源"
npm install --no-audit --no-fund || true
npx cap sync ios

echo "==> [4/5] archive（签名身份: $SIGN_IDENTITY ${TEAM:+team=$TEAM}）"
# 按工程后缀决定 -workspace / -project（SPM 工程优先 xcworkspace）
case "$PROJECT" in
  *.xcworkspace) PROJ_FLAG="-workspace" ;;
  *)             PROJ_FLAG="-project" ;;
esac
XCB_ARGS=(
  "$PROJ_FLAG" "$PROJECT"
  -scheme "$SCHEME"
  -configuration Release
  -sdk iphoneos
  -archivePath build/App.xcarchive
  CODE_SIGN_STYLE=Automatic
  "CODE_SIGN_IDENTITY=$SIGN_IDENTITY"
  "DEVELOPMENT_TEAM=$TEAM"
  "MARKETING_VERSION=2.9.8"
  "CURRENT_PROJECT_VERSION=1"
  ONLY_ACTIVE_ARCH=NO
)
xcodebuild archive "${XCB_ARGS[@]}"

echo "==> [5/5] 导出 IPA"
cat > build/ExportOptions.plist <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key><string>development</string>
  <key>teamID</key><string>$TEAM</string>
  <key>signingStyle</key><string>automatic</string>
  <key>stripSwiftSymbols</key><true/>
  <key>compileBitcode</key><false/>
</dict>
</plist>
EOF
xcodebuild -exportArchive \
  -archivePath build/App.xcarchive \
  -exportPath "$OUT" \
  -exportOptionsPlist build/ExportOptions.plist

echo ""
echo "✅ IPA 已生成："
ls -lh "$OUT"/*.ipa
echo "安装方式：Xcode → Devices and Simulators → 选中 iPhone → Add App..."
echo "      或 AirDrop / 第三方签名工具（AltStore、爱思助手）安装到真机"
