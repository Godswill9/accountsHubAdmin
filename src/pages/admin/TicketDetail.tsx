import { useState, useEffect, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
  getTicketById,
  closeTicket,
  assignTicket,
} from "@/services/ticketsService";
import {
  getMessagesByTicketId,
  sendMessageAsAdmin,
  markMessageSeenByAdmin,
  uploadMessageFiles,
} from "@/services/messagesService";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardFooter,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { toast } from "sonner";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import {
  MessageSquare,
  ChevronLeft,
  Paperclip,
  Send,
  UserCheck,
  CheckCircle,
  X,
  FileText,
  Image,
  Headset,
  Loader2,
  Download,
} from "lucide-react";
import Person from "@/components/admin/Person";

interface Message {
  id: string;
  message: string;
  ticketId: string;
  sender_id: string;
  admin_id?: string;
  messageType: string;
  seen: boolean;
  time_received: string;
  attachments?: string[];
  seen_by_admin:number;
}

const TicketDetail = () => {
  const { ticketId } = useParams<{ ticketId: string }>();
  const [newMessage, setNewMessage] = useState("");
  const [files, setFiles] = useState<FileList | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const { admin } = useAuth();
  const [fetchedImage, setFetchedImage] = useState<Record<string, { src: string; name: string }>>({});
const [selectedImage, setSelectedImage] = useState<string | null>(null);


  const queryClient = useQueryClient();

  const { data: ticketData, isLoading: isTicketLoading } = useQuery({
    queryKey: ["ticket", ticketId],
    queryFn: () => getTicketById(ticketId!),
    enabled: !!ticketId,
  });

  const { data: messagesData, isLoading: isMessagesLoading } = useQuery({
    queryKey: ["messages", ticketId],
    queryFn: () => getMessagesByTicketId(ticketId!),
    enabled: !!ticketId,
    refetchInterval: 4000, // near-real-time; react-query pauses while the tab is hidden
  });

  const sendMessageMutation = useMutation({
    mutationFn: (messageData: any) => sendMessageAsAdmin(messageData),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["messages", ticketId] });
      setNewMessage("");
      setSelectedFiles([]);
      setFiles(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    },
    onError: (error: any) => {
      toast.error(error.message || "Failed to send message");
    },
  });

  // Load each attachment once (keyed by its get-image link); the messages list refetches every 4s.
  const requested = useRef(new Set<string>());
  useEffect(() => {
    (messagesData?.result || []).forEach((message: Message) => {
      const link = message.message;
      if (!link.startsWith("get-image") || requested.current.has(link)) return;
      requested.current.add(link);
      fetch(`${import.meta.env.VITE_API_BASE_URL}/${link}`, { credentials: "include" })
        .then(async (r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const src = await r.text();
          const name = decodeURIComponent(r.headers.get("X-File-Name") || "attachment");
          setFetchedImage((prev) => ({ ...prev, [link]: { src, name } }));
        })
        .catch((error) => {
          requested.current.delete(link); // retry on the next poll
          console.error("Error fetching attachment:", error);
        });
    });
  }, [messagesData?.result]);

  const uploadFilesMutation = useMutation({
    mutationFn: (formData: FormData) => uploadMessageFiles(formData),
    onSuccess: () => {
      // The upload endpoint already stores one chat message per file; don't send another.
      queryClient.invalidateQueries({ queryKey: ["messages", ticketId] });
      setIsUploading(false);
      setSelectedFiles([]);
      setFiles(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    },
    onError: (error: any) => {
      toast.error(error.message || "Failed to upload files");
      setIsUploading(false);
    },
  });

  const markSeenMutation = useMutation({
    mutationFn: (messageId: string) => markMessageSeenByAdmin(messageId),
    onError: (error: any) => {
      console.error("Failed to mark message as seen:", error);
    },
  });

  const closeTicketMutation = useMutation({
    mutationFn: (id: string) => closeTicket(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ticket", ticketId] });
      toast.success("Ticket closed successfully");
    },
    onError: (error: any) => {
      toast.error(error.message || "Failed to close ticket");
    },
  });

  const assignTicketMutation = useMutation({
    mutationFn: (id: string) => assignTicket(id, admin?.admin_id || ""),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ticket", ticketId] });
      toast.success("Ticket assigned to you");
    },
    onError: (error: any) => {
      toast.error(error.message || "Failed to assign ticket");
    },
  });

  // Mark unread messages as seen
  useEffect(() => {
    if (messagesData?.result) {
      messagesData.result.forEach((message: Message) => {
        if (message.seen_by_admin === 0 && message.sender_id !== admin?.admin_id && ticketData.ticket.admin_id !== null) {
          markSeenMutation.mutate(message.id);
        }
      });
    }
  }, [messagesData?.result, admin?.admin_id]);

  // Scroll to bottom when messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messagesData?.result]);

  // Handle file selection
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const filesArray = Array.from(e.target.files);
      setSelectedFiles(filesArray);
      setFiles(e.target.files);
    }
  };

  // Remove a selected file
  const removeFile = (index: number) => {
    const newSelectedFiles = [...selectedFiles];
    newSelectedFiles.splice(index, 1);
    setSelectedFiles(newSelectedFiles);

    // Create a new DataTransfer object
    const dataTransfer = new DataTransfer();

    // Add remaining files to the DataTransfer object
    if (files) {
      Array.from(files).forEach((file, i) => {
        if (i !== index) {
          dataTransfer.items.add(file);
        }
      });
    }

    // Set the new FileList
    setFiles(dataTransfer.files);

    // Reset file input if all files are removed
    if (dataTransfer.files.length === 0 && fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!newMessage.trim() && (!files || files.length === 0)) {
      toast.error("Please enter a message or attach a file");
      return;
    }

    if (files && files.length > 0) {
      // Handle file upload
      setIsUploading(true);

      const formData = new FormData();
      for (let i = 0; i < files.length; i++) {
        formData.append("files", files[i]);
      }
      formData.append("ticketId", ticketId!);
      formData.append("senderId", "admin"); // this browser may also hold a buyer/seller login

      uploadFilesMutation.mutate(formData);
    } else {
      // Handle text message
      sendMessageMutation.mutate({
        ticket_id: ticketId,
        message: newMessage,
        admin_id: admin?.admin_id,
        message_type: "text",
      });
    }
  };

  const handleCloseTicket = () => {
    if (window.confirm("Are you sure you want to close this ticket?")) {
      closeTicketMutation.mutate(ticketId!);
    }
  };

  const handleAssignTicket = () => {
    assignTicketMutation.mutate(ticketId!);
  };

  // Trigger file input click
  const handleAttachClick = () => {
    fileInputRef.current?.click();
  };

  const formatTimestamp = (timestamp: string) => {
    const date = new Date(timestamp);
    return date.toLocaleString();
  };

  // Get file icon based on type
  const getFileIcon = (filename: string) => {
    const extension = filename.split(".").pop()?.toLowerCase();

    if (["jpg", "jpeg", "png", "gif", "webp"].includes(extension || "")) {
      return <Image className="h-4 w-4" />;
    }

    return <FileText className="h-4 w-4" />;
  };

  if (isTicketLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-primary"></div>
      </div>
    );
  }

  const ticket = ticketData?.ticket;
  // Older uploads were saved twice (as "image" and again as text); show each attachment once.
  const seenLinks = new Set<string>();
  const messages = (messagesData?.result || []).filter((m: Message) => {
    if (!m.message.startsWith("get-image")) return true;
    if (seenLinks.has(m.message)) return false;
    seenLinks.add(m.message);
    return true;
  });
  const ownerName = ticket?.submitted_by_name || "User";
  const ownerInitials = ownerName.split(/\s+/).map((w: string) => w[0]).slice(0, 2).join("").toUpperCase();
  const isClosed = ticket?.status.toLowerCase() === "closed";
  const isAssigned = !!ticket?.admin_id;
  const isAssignedToCurrentAdmin = ticket?.admin_id === admin?.admin_id;

  return (
    <div className="space-y-6 animate-fade-in h-full flex flex-col">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            onClick={() => navigate("/admin/dashboard/tickets")}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-3xl font-bold tracking-tight">
              {ticket?.title || "Support Ticket"}
            </h1>
            <p className="text-muted-foreground">
              Ticket #{ticket?.id} - {ticket?.status}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          {!isAssigned && (
            <Button
              variant="outline"
              onClick={handleAssignTicket}
              disabled={isClosed || assignTicketMutation.isPending}
            >
              <UserCheck className="mr-2 h-4 w-4" />
              Assign to Me
            </Button>
          )}
          {!isClosed && (
            <Button
              variant="outline"
              onClick={handleCloseTicket}
              disabled={closeTicketMutation.isPending}
            >
              <CheckCircle className="mr-2 h-4 w-4" />
              Close Ticket
            </Button>
          )}
        </div>
      </div>

     <div className="flex flex-col md:flex-row gap-6 flex-1">
       <div className="flex-1 md:w-3/4 flex flex-col">
          <Card className="glass-card flex-1 flex flex-col">
            <CardHeader className="pb-3">
              <CardTitle>Conversation</CardTitle>
            </CardHeader>
<CardContent className="flex-1 px-2">
  {isMessagesLoading ? (
    <div className="flex items-center justify-center h-60">
      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
    </div>
  ) : messages.length === 0 ? (
    <div className="text-center py-8 text-muted-foreground">
      <MessageSquare className="h-12 w-12 mx-auto mb-4 opacity-20" />
      <p>No messages yet</p>
    </div>
  ) : (
   <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
      {messages
        .slice()
        .sort(
          (a: Message, b: Message) =>
            new Date(a.time_received).getTime() -
            new Date(b.time_received).getTime()
        )
        .map((message: Message) => {
          const isAdmin = message.sender_id === "admin";
          const isAttachment = message.message.startsWith("get-image");
          const file = fetchedImage[message.message];
          return (
            <div
              key={message.id}
              className={`flex items-end gap-2 ${isAdmin ? "flex-row-reverse" : ""}`}
            >
              <Avatar className="h-8 w-8 shrink-0" title={isAdmin ? "Support (admin)" : ownerName}>
                <AvatarFallback className={isAdmin ? "bg-primary text-primary-foreground" : "bg-slate-200 text-slate-700 text-xs font-semibold"}>
                  {isAdmin ? <Headset className="h-4 w-4" /> : ownerInitials}
                </AvatarFallback>
              </Avatar>
              <div className={`flex flex-col max-w-[80%] ${isAdmin ? "items-end" : "items-start"}`}>
                <span className="text-xs font-medium text-muted-foreground mb-1">
                  {isAdmin ? "Support" : ownerName}
                </span>
                <div
                  className={`rounded-2xl break-words ${isAttachment ? "p-1.5" : "px-4 py-2"} ${
                    isAdmin
                      ? "bg-primary text-primary-foreground rounded-br-sm"
                      : "bg-muted rounded-bl-sm"
                  }`}
                >
                  {!isAttachment ? (
                    <p className="whitespace-pre-wrap">{message.message}</p>
                  ) : !file ? (
                    <div className="flex items-center gap-2 px-3 py-2 text-sm opacity-80">
                      <Loader2 className="h-4 w-4 animate-spin" /> Loading attachment…
                    </div>
                  ) : file.src.startsWith("data:image/") ? (
                    <img
                      src={file.src}
                      alt={file.name}
                      className="max-h-64 max-w-full rounded-xl cursor-zoom-in"
                      onClick={() => setSelectedImage(file.src)}
                    />
                  ) : (
                    <a
                      href={file.src}
                      download={file.name}
                      className="flex items-center gap-3 px-3 py-2 text-sm"
                    >
                      <FileText className="h-8 w-8 shrink-0 opacity-80" />
                      <span className="min-w-0">
                        <span className="block font-medium truncate max-w-[220px]">{file.name}</span>
                        <span className="flex items-center gap-1 text-xs opacity-75"><Download className="h-3 w-3" /> Download</span>
                      </span>
                    </a>
                  )}
                </div>
                <span className="text-[11px] mt-1 text-muted-foreground">
                  {formatTimestamp(message.time_received)}
                </span>
              </div>
            </div>
          );
        })}
      <div ref={messagesEndRef} />
    </div>
  )}
{selectedImage && (
  <div
    className="fixed inset-0 z-50 bg-black bg-opacity-70 flex items-center justify-center"
    onClick={() => setSelectedImage(null)}
  >
    <div
      className="bg-transparent max-w-[90vw] max-h-[80vh] p-2 rounded-lg flex items-center justify-center"
      onClick={(e) => e.stopPropagation()}
    >
      <img
        src={selectedImage}
        alt="Preview"
        className="max-w-full max-h-full object-contain rounded shadow-lg"
      />
    </div>
  </div>
)}

</CardContent>

            <CardFooter className="border-t p-4">
              <form onSubmit={handleSendMessage} className="w-full">
                <div className="flex flex-col space-y-2 w-full">
                  {selectedFiles.length > 0 && (
                    <div className="border-t border-gray-200 pt-2 px-3 mb-2">
                      <p className="text-sm text-gray-500 mb-1">
                        Selected files:
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {selectedFiles.map((file, index) => (
                          <div
                            key={index}
                            className="flex items-center bg-gray-100 rounded-md px-2 py-1 text-sm"
                          >
                            {getFileIcon(file.name)}
                            <span className="mx-1 max-w-[150px] overflow-hidden text-ellipsis whitespace-nowrap">
                              {file.name}
                            </span>
                            <button
                              type="button"
                              onClick={() => removeFile(index)}
                              className="text-gray-500 hover:text-red-500"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex gap-2">
                    <textarea
                      placeholder={
                        isClosed
                          ? "This ticket is closed"
                          : "Type your message here..."
                      }
                      value={newMessage}
                      onChange={(e) => setNewMessage(e.target.value)}
                      disabled={isClosed || !isAssignedToCurrentAdmin}
                      className="flex-1 min-h-[60px] rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                    />
                    <div className="flex flex-col gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        disabled={isClosed || !isAssignedToCurrentAdmin}
                        onClick={handleAttachClick}
                      >
                        <Paperclip className="h-4 w-4" />
                        <span className="sr-only">Attach file</span>
                      </Button>
                      <Button
                        type="submit"
                        size="icon"
                        disabled={
                          isClosed ||
                          isUploading ||
                          sendMessageMutation.isPending ||
                          (!newMessage.trim() &&
                            (!files || files.length === 0)) ||
                          !isAssignedToCurrentAdmin
                        }
                      >
                        <Send className="h-4 w-4" />
                        <span className="sr-only">Send message</span>
                      </Button>
                    </div>
                    <input
                      type="file"
                      ref={fileInputRef}
                      onChange={handleFileChange}
                      className="hidden"
                      multiple
                    />
                  </div>
                </div>

                {!isAssignedToCurrentAdmin && !isClosed && (
                  <p className="text-sm text-amber-500 mt-2">
                    You need to assign this ticket to yourself before you can
                    reply.
                  </p>
                )}
              </form>
            </CardFooter>
          </Card>
        </div>

       <div className="md:w-1/4">
          <Card className="glass-card">
            <CardHeader className="pb-3">
              <CardTitle>Ticket Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <p className="text-sm font-medium text-muted-foreground">
                  Status
                </p>
                <p className="font-medium capitalize">{ticket?.status}</p>
              </div>
              <div>
                <p className="text-sm font-medium text-muted-foreground">
                  Created On
                </p>
                <p className="font-medium">
                  {ticket?.created_at
                    ? new Date(ticket.created_at).toLocaleDateString()
                    : "N/A"}
                </p>
              </div>
              <div>
                <p className="text-sm font-medium text-muted-foreground">
                  Submitted By
                </p>
                <Person name={ticket?.submitted_by_name} email={ticket?.submitted_by_email} type={ticket?.submitted_by_type} id={ticket?.user_id} />
              </div>
              <div>
                <p className="text-sm font-medium text-muted-foreground">
                  Assigned To
                </p>
                {ticket?.admin_id
                  ? <Person name={ticket.assigned_to_name} email={ticket.assigned_to_email} id={ticket.admin_id} />
                  : <p className="font-medium">Unassigned</p>}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
};

export default TicketDetail;
