// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.realtimeKit.Preset, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.realtimeKit.Preset("case", {
  "appId": "thermite-test-app-id",
  "config": {
    "maxScreenshareCount": 1,
    "maxVideoStreams": {
      "desktop": 1,
      "mobile": 1
    },
    "media": {
      "screenshare": {
        "frameRate": 1,
        "quality": "hd"
      },
      "video": {
        "frameRate": 1,
        "quality": "hd"
      }
    },
    "viewType": "GROUP_CALL"
  },
  "permissions": {
    "acceptWaitingRequests": true,
    "canAcceptProductionRequests": true,
    "canChangeParticipantPermissions": true,
    "canEditDisplayName": true,
    "canLivestream": true,
    "canRecord": true,
    "canSpotlight": true,
    "chat": {
      "private": {
        "canReceive": true,
        "canSend": true,
        "files": true,
        "text": true
      },
      "public": {
        "canSend": true,
        "files": true,
        "text": true
      }
    },
    "connectedMeetings": {
      "canAlterConnectedMeetings": true,
      "canSwitchConnectedMeetings": true,
      "canSwitchToParentMeeting": true
    },
    "disableParticipantAudio": true,
    "disableParticipantScreensharing": true,
    "disableParticipantVideo": true,
    "hiddenParticipant": true,
    "kickParticipant": true,
    "media": {
      "audio": {
        "canProduce": "ALLOWED"
      },
      "screenshare": {
        "canProduce": "ALLOWED"
      },
      "video": {
        "canProduce": "ALLOWED"
      }
    },
    "pinParticipant": true,
    "plugins": {
      "canClose": true,
      "canEditConfig": true,
      "canStart": true,
      "config": {}
    },
    "polls": {
      "canCreate": true,
      "canView": true,
      "canVote": true
    },
    "recorderType": "RECORDER",
    "showParticipantList": true,
    "waitingRoomType": "SKIP"
  },
  "ui": {
    "designTokens": {
      "borderRadius": "sharp",
      "borderWidth": "none",
      "colors": {
        "background": {
          "600": "thermite-test",
          "700": "thermite-test",
          "800": "thermite-test",
          "900": "thermite-test",
          "1000": "thermite-test"
        },
        "brand": {
          "300": "thermite-test",
          "400": "thermite-test",
          "500": "thermite-test",
          "600": "thermite-test",
          "700": "thermite-test"
        },
        "danger": "thermite-test",
        "success": "thermite-test",
        "text": "thermite-test",
        "textOnBrand": "thermite-test",
        "videoBg": "thermite-test",
        "warning": "thermite-test"
      },
      "spacingBase": 1,
      "theme": "darkest"
    }
  }
})

return { id: made.id }
