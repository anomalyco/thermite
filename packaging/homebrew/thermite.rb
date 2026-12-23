class Thermite < Formula
  desc "Infrastructure as code for agents"
  homepage "https://github.com/anomalyco/thermite"
  version "@VERSION@"
  license "MIT"

  on_macos do
    depends_on arch: :arm64
    on_arm do
      url "@URL_MACOS_ARM64@"
      sha256 "@SHA256_MACOS_ARM64@"
    end
  end

  on_linux do
    on_intel do
      url "@URL_LINUX_X64@"
      sha256 "@SHA256_LINUX_X64@"
    end
    on_arm do
      url "@URL_LINUX_ARM64@"
      sha256 "@SHA256_LINUX_ARM64@"
    end
  end

  def install
    bin.install "thermite"
  end

  test do
    assert_equal "thermite #{version}", shell_output("#{bin}/thermite --version").strip
  end
end
