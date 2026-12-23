// Broadcasts are invalidation hints only. All state and permissions come from RPC.
window.FrogsRealtime = (() => {
  let socket, heartbeat, retry, topic, config, ref = 0, stopped = true;
  function send(event, payload, channel = topic) {
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    socket.send(JSON.stringify({topic:channel,event,payload,ref:String(++ref)}));
  }
  function connect() {
    if (stopped || !window.WebSocket) return;
    try {
      const url = new URL(config.url.replace(/^http/, "ws").replace(/\/+$/, "") + "/realtime/v1/websocket");
      url.searchParams.set("apikey",config.key);
      url.searchParams.set("vsn","1.0.0");
      socket = new WebSocket(url);
      socket.onopen = () => {
        send("phx_join",{config:{broadcast:{self:false},presence:{key:""},postgres_changes:[]}});
        heartbeat = setInterval(()=>send("heartbeat",{},"phoenix"),25000);
      };
      socket.onmessage = event => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.event === "phx_reply" && msg.payload?.status === "ok" && msg.topic === topic)
            config.status(true);
          if (msg.event === "broadcast" && msg.payload?.event === "refresh") config.refresh();
        } catch (_) {}
      };
      socket.onclose = () => {
        clearInterval(heartbeat);
        if (!stopped) {config.status(false); retry=setTimeout(connect,4000);}
      };
      socket.onerror = () => socket.close();
    } catch (_) {
      config.status(false);
      retry=setTimeout(connect,4000);
    }
  }
  function stop() {
    stopped=true;
    clearTimeout(retry);clearInterval(heartbeat);
    if(socket){socket.onclose=null;socket.close();socket=null;}
  }
  return {
    start(options){
      stop();config=options;topic="realtime:frogs-"+options.room;stopped=false;connect();
    },
    notify(){send("broadcast",{type:"broadcast",event:"refresh",payload:{}});},
    stop
  };
})();
