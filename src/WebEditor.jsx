import React, { useEffect, useRef, useState } from 'react'
import Editor from './Editor'

function useWebPlayer(id, lines, notify) {
  const mount = useRef(null)
  const player = useRef(null)
  const [active, setActive] = useState(-1)
  useEffect(() => {
    let disposed = false
    let timer
    function ready() {
      if (disposed || !mount.current) return
      const div = document.createElement('div')
      mount.current.replaceChildren(div)
      player.current = new window.YT.Player(div, {
        videoId: id,
        playerVars: { playsinline: 1, origin: location.origin },
        events: {
          onError: () => notify('Playback unavailable here. Use the YouTube link under the video.'),
          onReady: () => {
            timer = setInterval(() => {
              const time = player.current?.getCurrentTime?.()
              if (Number.isFinite(time))
                setActive(lines.findLastIndex((line) => line.start <= time))
            }, 400)
          },
        },
      })
    }
    if (window.YT?.Player) ready()
    else {
      window.onYouTubeIframeAPIReady = ready
      if (!document.querySelector('#player-api')) {
        const script = document.createElement('script')
        script.id = 'player-api'
        script.src = 'https://www.youtube.com/iframe_api'
        document.head.append(script)
      }
    }
    return () => {
      disposed = true
      clearInterval(timer)
      player.current?.destroy?.()
      player.current = null
    }
  }, [id])

  function seek(start) {
    if (player.current?.seekTo) {
      player.current.seekTo(start, true)
      player.current.playVideo()
    } else {
      window.open(
        'https://www.youtube.com/watch?v=' + id + '&t=' + Math.floor(start),
        '_blank',
        'noopener',
      )
    }
  }

  return {
    active,
    seek,
    renderMedia: () => <div className="player" ref={mount} />,
  }
}

export default function WebEditor(props) {
  const [lines, setLines] = useState(props.doc.segments)
  useEffect(() => {
    setLines(props.doc.segments)
  }, [props.doc.id, props.doc.segments])
  const player = useWebPlayer(props.doc.video_id, lines, props.notify)
  return <Editor {...props} player={player} onLinesChange={setLines} />
}
