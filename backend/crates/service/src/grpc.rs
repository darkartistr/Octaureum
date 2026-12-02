use crate::api::{self, AppState};
use rwa_proto::rwa::token::v1::{
    token_service_server::TokenService, BurnRequest, BurnResponse, CreateMintRequest,
    CreateMintResponse, MintToRequest, MintToResponse, TransferRequest, TransferResponse,
};
use solana_sdk::pubkey::Pubkey;
use std::str::FromStr;
use tonic::{Request, Response, Status};

#[derive(Clone)]
pub struct TokenGrpcService {
    state: AppState,
}

impl TokenGrpcService {
    pub fn new(state: AppState) -> Self {
        Self { state }
    }
}

#[tonic::async_trait]
impl TokenService for TokenGrpcService {
    async fn create_mint(
        &self,
        request: Request<CreateMintRequest>,
    ) -> Result<Response<CreateMintResponse>, Status> {
        let decimals = u8::try_from(request.into_inner().decimals)
            .map_err(|_| Status::invalid_argument("decimals must be 0..=9"))?;
        if decimals > 9 {
            return Err(Status::invalid_argument("decimals must be 0..=9"));
        }
        let (mint, sig) = self
            .state
            .sol
            .create_mint(decimals)
            .await
            .map_err(|_| Status::unavailable("Solana transaction failed"))?;
        sqlx::query(
            "INSERT INTO token_mints(mint,decimals) VALUES($1,$2) ON CONFLICT(mint) DO NOTHING",
        )
        .bind(mint.to_string())
        .bind(i32::from(decimals))
        .execute(self.state.db.pool())
        .await
        .map_err(|_| Status::unavailable("database operation failed"))?;
        let event = serde_json::json!({"type":"CREATE_MINT","mint":mint.to_string(),"signature":sig.to_string(),"decimals":decimals,"ts":chrono::Utc::now().to_rfc3339()});
        api::record_op(
            &self.state,
            "CREATE_MINT",
            mint.to_string(),
            "0".to_string(),
            None,
            None,
            Some(sig.to_string()),
            "SUCCESS",
            None,
            event,
        )
        .await
        .map_err(|_| Status::unavailable("database operation failed"))?;
        self.state
            .metrics
            .token_ops
            .with_label_values(&["create_mint", "success"])
            .inc();
        Ok(Response::new(CreateMintResponse {
            mint: mint.to_string(),
            signature: sig.to_string(),
        }))
    }

    async fn mint_to(
        &self,
        request: Request<MintToRequest>,
    ) -> Result<Response<MintToResponse>, Status> {
        let req = request.into_inner();
        if req.amount == 0 {
            return Err(Status::invalid_argument("amount must be positive"));
        }
        let mint =
            Pubkey::from_str(&req.mint).map_err(|_| Status::invalid_argument("invalid mint"))?;
        api::ensure_registered_mint(&self.state, mint)
            .await
            .map_err(|_| Status::not_found("mint is not registered by this service"))?;
        let recipient = Pubkey::from_str(&req.recipient_owner)
            .map_err(|_| Status::invalid_argument("invalid recipient_owner"))?;
        let (ata, sig) = self
            .state
            .sol
            .mint_to(mint, recipient, req.amount)
            .await
            .map_err(|_| Status::unavailable("Solana transaction failed"))?;
        let event = serde_json::json!({"type":"MINT_TO","mint":req.mint,"recipient_owner":req.recipient_owner,"recipient_ata":ata.to_string(),"amount":req.amount.to_string(),"signature":sig.to_string(),"ts":chrono::Utc::now().to_rfc3339()});
        api::record_op(
            &self.state,
            "MINT_TO",
            req.mint,
            req.amount.to_string(),
            None,
            Some(req.recipient_owner),
            Some(sig.to_string()),
            "SUCCESS",
            None,
            event,
        )
        .await
        .map_err(|_| Status::unavailable("database operation failed"))?;
        self.state
            .metrics
            .token_ops
            .with_label_values(&["mint_to", "success"])
            .inc();
        Ok(Response::new(MintToResponse {
            signature: sig.to_string(),
            recipient_ata: ata.to_string(),
        }))
    }

    async fn transfer(
        &self,
        request: Request<TransferRequest>,
    ) -> Result<Response<TransferResponse>, Status> {
        let req = request.into_inner();
        if req.amount == 0 {
            return Err(Status::invalid_argument("amount must be positive"));
        }
        let mint =
            Pubkey::from_str(&req.mint).map_err(|_| Status::invalid_argument("invalid mint"))?;
        api::ensure_registered_mint(&self.state, mint)
            .await
            .map_err(|_| Status::not_found("mint is not registered by this service"))?;
        let sender = Pubkey::from_str(&req.sender_owner)
            .map_err(|_| Status::invalid_argument("invalid sender_owner"))?;
        let recipient = Pubkey::from_str(&req.recipient_owner)
            .map_err(|_| Status::invalid_argument("invalid recipient_owner"))?;
        if sender != self.state.sol.authority_pubkey() {
            return Err(Status::permission_denied(
                "sender must be service authority",
            ));
        }
        let ((sender_ata, recipient_ata), sig) = self
            .state
            .sol
            .transfer(mint, sender, recipient, req.amount)
            .await
            .map_err(|_| Status::unavailable("Solana transaction failed"))?;
        let event = serde_json::json!({"type":"TRANSFER","mint":req.mint,"sender_owner":req.sender_owner,"recipient_owner":req.recipient_owner,"sender_ata":sender_ata.to_string(),"recipient_ata":recipient_ata.to_string(),"amount":req.amount.to_string(),"signature":sig.to_string(),"ts":chrono::Utc::now().to_rfc3339()});
        api::record_op(
            &self.state,
            "TRANSFER",
            req.mint,
            req.amount.to_string(),
            Some(req.sender_owner),
            Some(req.recipient_owner),
            Some(sig.to_string()),
            "SUCCESS",
            None,
            event,
        )
        .await
        .map_err(|_| Status::unavailable("database operation failed"))?;
        self.state
            .metrics
            .token_ops
            .with_label_values(&["transfer", "success"])
            .inc();
        Ok(Response::new(TransferResponse {
            signature: sig.to_string(),
            sender_ata: sender_ata.to_string(),
            recipient_ata: recipient_ata.to_string(),
        }))
    }

    async fn burn(&self, request: Request<BurnRequest>) -> Result<Response<BurnResponse>, Status> {
        let req = request.into_inner();
        if req.amount == 0 {
            return Err(Status::invalid_argument("amount must be positive"));
        }
        let mint =
            Pubkey::from_str(&req.mint).map_err(|_| Status::invalid_argument("invalid mint"))?;
        api::ensure_registered_mint(&self.state, mint)
            .await
            .map_err(|_| Status::not_found("mint is not registered by this service"))?;
        let owner =
            Pubkey::from_str(&req.owner).map_err(|_| Status::invalid_argument("invalid owner"))?;
        if owner != self.state.sol.authority_pubkey() {
            return Err(Status::permission_denied("owner must be service authority"));
        }
        let (ata, sig) = self
            .state
            .sol
            .burn(mint, owner, req.amount)
            .await
            .map_err(|_| Status::unavailable("Solana transaction failed"))?;
        let event = serde_json::json!({"type":"BURN","mint":req.mint,"owner":req.owner,"owner_ata":ata.to_string(),"amount":req.amount.to_string(),"signature":sig.to_string(),"ts":chrono::Utc::now().to_rfc3339()});
        api::record_op(
            &self.state,
            "BURN",
            req.mint,
            req.amount.to_string(),
            Some(req.owner),
            None,
            Some(sig.to_string()),
            "SUCCESS",
            None,
            event,
        )
        .await
        .map_err(|_| Status::unavailable("database operation failed"))?;
        self.state
            .metrics
            .token_ops
            .with_label_values(&["burn", "success"])
            .inc();
        Ok(Response::new(BurnResponse {
            signature: sig.to_string(),
            owner_ata: ata.to_string(),
        }))
    }
}
