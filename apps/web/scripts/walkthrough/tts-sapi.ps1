# Fallback narration voice: Windows System.Speech to a WAV file (used by tts.mjs when edge-tts is not available).
param(
  [Parameter(Mandatory = $true)][string]$Text,
  [Parameter(Mandatory = $true)][string]$Out,
  [string]$Voice = "Microsoft Zira Desktop",
  [int]$Rate = 0
)
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  $s.SelectVoice($Voice)
  $s.Rate = $Rate
  $s.SetOutputToWaveFile($Out)
  $s.Speak($Text)
} finally {
  $s.Dispose()
}
