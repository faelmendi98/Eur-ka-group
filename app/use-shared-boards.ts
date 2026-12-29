"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { importLocalBoardsAutomatically } from "../worker/shared-boards-client";

type Block = { id:string; type:"text"|"image"; content:string; caption?:string; x:number; y:number; width:number };
type Stroke = { id:string; color:string; width:number; points:{x:number;y:number}[] };
type Board = { id:string; name:string; summary:string; pages:{id:string;title:string;blocks:Block[];strokes?:Stroke[]}[] };
type RemoteBoard = { id:string; document:Board; revision:number };
type Draft = { revision:number; document:Board };
type Pending = { document:Board; browserId:string; importKey:string };
type Lease = { boardId:string; token:string; revision:number };

function isBoard(value:unknown):value is Board {
  if(!value||typeof value!=="object")return false;
  const board=value as Board;
  return typeof board.id==="string"&&typeof board.name==="string"&&typeof board.summary==="string"&&Array.isArray(board.pages)&&board.pages.every(page=>
    page&&typeof page.id==="string"&&typeof page.title==="string"&&Array.isArray(page.blocks)&&page.blocks.every(block=>
      block&&typeof block.id==="string"&&(block.type==="text"||block.type==="image")&&typeof block.content==="string"&&
      (block.x===undefined||Number.isFinite(block.x))&&(block.y===undefined||Number.isFinite(block.y))&&(block.width===undefined||Number.isFinite(block.width))
    )&&(page.strokes===undefined||(Array.isArray(page.strokes)&&page.strokes.every(stroke=>stroke&&typeof stroke.id==="string"&&typeof stroke.color==="string"&&Number.isFinite(stroke.width)&&Array.isArray(stroke.points)&&stroke.points.every(point=>point&&Number.isFinite(point.x)&&Number.isFinite(point.y)))))
  );
}

function normalize(board:Board):Board {
  return {...board,pages:board.pages.map(page=>({...page,blocks:page.blocks.map((block,index)=>({...block,
    x:typeof block.x==="number"?block.x:80+(index%4)*70,
    y:typeof block.y==="number"?block.y:80+(index%5)*90,
    width:typeof block.width==="number"?block.width:block.type==="image"?280:260,
  }))}))};
}

async function request<T>(url:string,method="GET",body?:unknown):Promise<T> {
  const response=await fetch(url,{method,cache:"no-store",...(body===undefined?{}:{headers:{"content-type":"application/json"},body:JSON.stringify(body)})});
  const result=await response.json();
  if(!response.ok)throw new Error(response.status===409?"Ce board est verrouillé ou a été modifié. Votre brouillon local est conservé.":result.error||"Opération sur le board impossible.");
  return result as T;
}

export function useSharedBoards(enabled:boolean,projectId:string,userId:string,canModify:boolean,boards:Board[],setBoards:Dispatch<SetStateAction<Board[]>>,selectedId:string|null,setSelectedId:Dispatch<SetStateAction<string|null>>,setSelectedPageId:Dispatch<SetStateAction<string|null>>) {
  const [loading,setLoading]=useState(enabled);
  const [ready,setReady]=useState(false);
  const [editable,setEditable]=useState(false);
  const [error,setError]=useState("");
  const boardsRef=useRef(boards);
  const leaseRef=useRef<Lease|null>(null);
  const revisionsRef=useRef(new Map<string,number>());
  const pendingRef=useRef<string|null>(null);
  const savingRef=useRef(false);
  const creatingRef=useRef(false);
  const timerRef=useRef<ReturnType<typeof setTimeout>|null>(null);
  const openSequence=useRef(0);
  const base=`/api/v1/global-projects/${encodeURIComponent(projectId)}/boards`;
  const draftKey=useCallback((boardId:string)=>`eureka-board-draft:${encodeURIComponent(userId)}:${encodeURIComponent(projectId)}:${encodeURIComponent(boardId)}`,[projectId,userId]);
  const pendingPrefix=`eureka-board-new:${encodeURIComponent(userId)}:${encodeURIComponent(projectId)}:`;
  const replaceBoards=useCallback((next:Board[])=>{boardsRef.current=next;setBoards(next)},[setBoards]);
  const boardUrl=useCallback((boardId:string)=>`${base}/${encodeURIComponent(boardId)}`,[base]);

  const load=useCallback(async()=>{
    const result=await request<{boards:RemoteBoard[]}>(base);
    if(!Array.isArray(result.boards)||result.boards.some(item=>!item||!isBoard(item.document)||item.id!==item.document.id||!Number.isSafeInteger(item.revision)||item.revision<1))throw new Error("Les boards partagés reçus sont invalides.");
    revisionsRef.current=new Map(result.boards.map(item=>[item.id,item.revision]));
    replaceBoards(result.boards.map(item=>normalize(item.document)));
  },[base,replaceBoards]);

  useEffect(()=>{
    if(!enabled)return;
    let active=true;
    void (async()=>{
      setLoading(true);
      let importError="";
      try{
        if(canModify){
          try{
            if(!navigator.locks)throw new Error("La migration des boards nécessite les verrous du navigateur. Les données locales sont conservées.");
            await importLocalBoardsAutomatically(projectId,{
              storage:window.localStorage,
              withProjectLock:async(id,work)=>await navigator.locks.request(`eureka-board-import:${id}`,work),
              send:async(_id,document,identity)=>request(`${base}/import`,"POST",{document,...identity}),
            });
            const keys=Array.from({length:window.localStorage.length},(_,index)=>window.localStorage.key(index)).filter((key):key is string=>Boolean(key?.startsWith(pendingPrefix)));
            for(const key of keys){
              const raw=window.localStorage.getItem(key);
              if(!raw)continue;
              const pending:Pending=JSON.parse(raw);
              if(!isBoard(pending.document)||typeof pending.browserId!=="string"||typeof pending.importKey!=="string")throw new Error("Un board en attente est invalide. Sa copie locale est conservée.");
              await request(`${base}/import`,"POST",pending);
              window.localStorage.removeItem(key);
            }
          }catch(reason){importError=reason instanceof Error?reason.message:"Migration locale impossible."}
        }
        await load();
        if(active){setReady(true);setError(importError)}
      }catch(reason){if(active){setReady(false);setError(reason instanceof Error?reason.message:"Chargement des boards impossible.")}}
      finally{if(active)setLoading(false)}
    })();
    return ()=>{active=false};
  },[enabled,canModify,projectId,base,pendingPrefix,load]);

  const release=useCallback(()=>{
    openSequence.current++;
    const lease=leaseRef.current;
    leaseRef.current=null;
    pendingRef.current=null;
    if(timerRef.current)clearTimeout(timerRef.current);
    setEditable(false);
    if(lease)void request(`${boardUrl(lease.boardId)}/lock/release`,"POST",{token:lease.token}).catch(reason=>console.error("board_lock_release_failed",reason));
  },[boardUrl]);

  useEffect(()=>()=>{release()},[release]);
  useEffect(()=>{
    if(!enabled||!editable)return;
    const interval=setInterval(()=>{
      const lease=leaseRef.current;
      if(!lease)return;
      void request(`${boardUrl(lease.boardId)}/lock/renew`,"POST",{token:lease.token}).catch(reason=>{
        if(leaseRef.current===lease){
          leaseRef.current=null;setEditable(false);
          setError(reason instanceof Error?reason.message:"Verrou perdu. Le brouillon local est conservé.");
        }
      });
    },30_000);
    return ()=>clearInterval(interval);
  },[enabled,editable,boardUrl]);

  const open=useCallback(async(boardId:string)=>{
    release();
    const sequence=++openSequence.current;
    let board=boardsRef.current.find(item=>item.id===boardId);
    if(!board)return;
    setSelectedId(boardId);setSelectedPageId(board.pages[0]?.id||null);setError("");
    if(!canModify)return;
    let token:string|null=null;
    try{
      const lock=await request<{token:string}>(`${boardUrl(boardId)}/lock`,"POST");
      token=lock.token;
      if(sequence!==openSequence.current){await request(`${boardUrl(boardId)}/lock/release`,"POST",{token:lock.token});return}
      await load();
      if(sequence!==openSequence.current){await request(`${boardUrl(boardId)}/lock/release`,"POST",{token:lock.token});return}
      board=boardsRef.current.find(item=>item.id===boardId);
      if(!board)throw new Error("Board introuvable.");
      const revision=revisionsRef.current.get(boardId);
      if(!revision)throw new Error("Révision du board indisponible.");
      let document=board;
      const raw=window.localStorage.getItem(draftKey(boardId));
      if(raw){
        const draft:Draft=JSON.parse(raw);
        if(!isBoard(draft.document)||draft.document.id!==boardId)throw new Error("Le brouillon local est invalide et reste conservé.");
        document=normalize(draft.document);
        if(draft.revision!==revision){
          if(JSON.stringify(document)!==JSON.stringify(board))throw new Error("Un brouillon local existe sur une autre version. Il est conservé et ne peut pas être écrasé.");
          window.localStorage.removeItem(draftKey(boardId));
        }else replaceBoards(boardsRef.current.map(item=>item.id===boardId?document:item));
      }
      leaseRef.current={boardId,token:lock.token,revision};
      setEditable(true);
    }catch(reason){
      if(token)void request(`${boardUrl(boardId)}/lock/release`,"POST",{token}).catch(error=>console.error("board_lock_release_failed",error));
      if(sequence===openSequence.current)setError(reason instanceof Error?reason.message:"Ouverture du board impossible.");
    }
  },[release,canModify,boardUrl,draftKey,load,replaceBoards,setSelectedId,setSelectedPageId]);

  const flush=useCallback(async()=>{
    if(savingRef.current)return;
    const lease=leaseRef.current;
    if(!lease)return;
    savingRef.current=true;
    try{
      while(pendingRef.current&&leaseRef.current===lease){
        const snapshot=pendingRef.current;
        const document:Board=JSON.parse(snapshot);
        const result=await request<{board:RemoteBoard}>(boardUrl(lease.boardId),"PUT",{token:lease.token,revision:lease.revision,document});
        if(!result.board||!Number.isSafeInteger(result.board.revision))throw new Error("Sauvegarde du board non confirmée.");
        if(leaseRef.current!==lease)break;
        lease.revision=result.board.revision;revisionsRef.current.set(lease.boardId,lease.revision);
        if(pendingRef.current===snapshot){pendingRef.current=null;window.localStorage.removeItem(draftKey(lease.boardId))}
        else if(pendingRef.current)window.localStorage.setItem(draftKey(lease.boardId),JSON.stringify({revision:lease.revision,document:JSON.parse(pendingRef.current)}));
      }
    }catch(reason){if(leaseRef.current===lease){leaseRef.current=null;setEditable(false);setError(reason instanceof Error?reason.message:"Sauvegarde impossible. Le brouillon local est conservé.")}}
    finally{
      savingRef.current=false;
      if(pendingRef.current&&leaseRef.current&&leaseRef.current!==lease)timerRef.current=setTimeout(()=>void flush(),0);
    }
  },[boardUrl,draftKey]);

  useEffect(()=>{
    if(!enabled||!editable)return;
    const lease=leaseRef.current;
    if(!lease)return;
    try{
      const raw=window.localStorage.getItem(draftKey(lease.boardId));
      if(raw){
        const draft:Draft=JSON.parse(raw);
        if(!isBoard(draft.document)||draft.revision!==lease.revision)throw new Error("Brouillon local incompatible avec cette version.");
        pendingRef.current=JSON.stringify(normalize(draft.document));
        timerRef.current=setTimeout(()=>void flush(),0);
      }
    }catch(reason){
      release();
      setError(reason instanceof Error?reason.message:"Lecture du brouillon impossible.");
    }
  },[enabled,editable,draftKey,flush,release]);

  const update=useCallback((change:(current:Board[])=>Board[])=>{
    const lease=leaseRef.current;
    if(!lease||lease.boardId!==selectedId)return false;
    const board=change(boardsRef.current).find(item=>item.id===lease.boardId);
    if(!board)return false;
    const next=boardsRef.current.map(item=>item.id===board.id?board:item);
    try{
      const snapshot=JSON.stringify(board);
      window.localStorage.setItem(draftKey(board.id),JSON.stringify({revision:lease.revision,document:board}));
      pendingRef.current=snapshot;replaceBoards(next);
      if(timerRef.current)clearTimeout(timerRef.current);
      timerRef.current=setTimeout(()=>void flush(),500);
      return true;
    }catch{setError("Brouillon local impossible à enregistrer. Vérifiez l’espace disponible.");return false}
  },[selectedId,draftKey,replaceBoards,flush]);

  const create=useCallback(async(document:Board)=>{
    if(!ready||creatingRef.current)return false;
    creatingRef.current=true;
    const key=pendingPrefix+crypto.randomUUID();
    const pending:Pending={document,browserId:crypto.randomUUID(),importKey:crypto.randomUUID()};
    try{
      window.localStorage.setItem(key,JSON.stringify(pending));
      const result=await request<{board:RemoteBoard}>(`${base}/import`,"POST",pending);
      if(!result.board||!isBoard(result.board.document)||result.board.id!==result.board.document.id||!Number.isSafeInteger(result.board.revision)||result.board.revision<1)throw new Error("Création du board non confirmée.");
      window.localStorage.removeItem(key);
      revisionsRef.current.set(result.board.id,result.board.revision);
      replaceBoards([...boardsRef.current,normalize(result.board.document)]);
      await open(result.board.id);
      return true;
    }catch(reason){setError(reason instanceof Error?reason.message:"Création impossible. Les données locales sont conservées.");return false}
    finally{creatingRef.current=false}
  },[ready,pendingPrefix,base,replaceBoards,open]);

  const remove=useCallback(async(boardId:string)=>{
    try{
      const revision=revisionsRef.current.get(boardId);
      if(!revision)throw new Error("Révision du board indisponible.");
      const lock=await request<{token:string}>(`${boardUrl(boardId)}/lock`,"POST");
      try{await request(boardUrl(boardId),"DELETE",{token:lock.token,revision})}
      catch(reason){await request(`${boardUrl(boardId)}/lock/release`,"POST",{token:lock.token});throw reason}
      replaceBoards(boardsRef.current.filter(item=>item.id!==boardId));setError("");
    }catch(reason){setError(reason instanceof Error?reason.message:"Suppression du board impossible.")}
  },[boardUrl,replaceBoards]);

  return {loading,ready,editable,error,open,release,update,create,remove,current:()=>boardsRef.current};
}
