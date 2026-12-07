import { Router, type IRouter } from "express";
import healthRouter from "./health";
import botsRouter from "./bots";
import modelsRouter from "./models";

const router: IRouter = Router();

router.use(healthRouter);
router.use(botsRouter);
router.use(modelsRouter);

export default router;
