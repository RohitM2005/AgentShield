package com.agentshield.audit;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.util.Set;
import java.util.UUID;

@RestController
@RequestMapping("/api/audit")
public class AuditController {
    private static final Set<String> ALLOWED=Set.of("page","size","requestId","eventType","search");
    private final AuditService service;
    public AuditController(AuditService service){this.service=service;}

    @GetMapping
    public AuditEventListResponse list(HttpServletRequest request,
            @RequestParam(defaultValue="0") int page,@RequestParam(defaultValue="20") int size,
            @RequestParam(required=false) String requestId,@RequestParam(required=false) String eventType,
            @RequestParam(defaultValue="") String search){
        request.getParameterMap().forEach((key,values)->{
            if(!ALLOWED.contains(key)||values.length!=1)throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        });
        if(page<0||size<1||size>100||search.length()>100||eventType!=null&&(eventType.isBlank()||eventType.length()>64))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        UUID id=null;
        if(requestId!=null){
            try{id=UUID.fromString(requestId);if(id.version()!=4)throw new IllegalArgumentException();}
            catch(IllegalArgumentException ex){throw new ResponseStatusException(HttpStatus.BAD_REQUEST);}
        }
        return service.list(page,size,id,eventType,search);
    }
}
