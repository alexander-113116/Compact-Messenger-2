# Spec Delta

## MODIFIED Requirements

### Requirement: Sound without a text notification
For a sound request, a shell SHALL play the system's notification sound and SHALL NOT show a popup or any other text. It
SHALL leave notifications that the web view raises itself as they are. A shell MAY let its own settings switch this sound
off, set its volume, or repeat it while the unread flag is set.

#### Scenario: Window minimised
- **WHEN** a sound is requested while the window is minimised
- **THEN** the sound plays and the shell shows no popup

#### Scenario: Switched off in the shell
- **WHEN** the user has switched the sound off in the shell's settings and a sound is requested
- **THEN** the shell plays nothing and the page's own sounds are unchanged

#### Scenario: Repeated by the shell
- **WHEN** the user has set a repeat interval in the shell's settings and the unread flag stays set
- **THEN** the shell plays the sound again without a new request from the page
